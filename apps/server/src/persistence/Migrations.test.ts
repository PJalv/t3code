import { assert, describe, it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import { migrationManifest, runMigrations } from "./Migrations.ts";

const v2Migrations = migrationManifest.filter(([id]) => id >= 55);
const newerMigrationId = Math.max(...migrationManifest.map(([id]) => id)) + 1;

const history = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<{
    readonly migration_id: number;
    readonly name: string;
  }>`
    SELECT migration_id, name FROM effect_sql_migrations ORDER BY migration_id
  `;
  return rows.map((row) => [row.migration_id, row.name] as const);
});

const v2TableCount = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql`
    SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'orchestration_v2_%'
  `;
  return rows.length;
});

// Frozen schema from earlier fork builds that recorded GerritPendingClones at an upstream id.
const legacyGerritDatabase = (legacyId: number) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    yield* runMigrations({ toMigrationInclusive: legacyId - 1 });
    yield* sql`CREATE TABLE gerrit_pending_clones (
    project_id TEXT PRIMARY KEY NOT NULL,
    destination_path TEXT NOT NULL UNIQUE,
    installation TEXT NOT NULL,
    gerrit_project TEXT NOT NULL,
    uncertain INTEGER NOT NULL DEFAULT 0 CHECK (uncertain IN (0, 1)),
    snapshot TEXT NOT NULL,
    gate_operation_id TEXT
  )`;
    yield* sql`CREATE TABLE gerrit_pending_clone_attempts (
    project_id TEXT NOT NULL REFERENCES gerrit_pending_clones(project_id) ON DELETE CASCADE,
    recovery_path TEXT NOT NULL,
    PRIMARY KEY (project_id, recovery_path)
  )`;
    yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (${legacyId}, 'GerritPendingClones')`;
    yield* sql`INSERT INTO gerrit_pending_clones VALUES ('p', '/p', 'i', 'g', 1, '{"saved":true}', 'gate')`;
    yield* sql`INSERT INTO gerrit_pending_clone_attempts VALUES ('p', '/recovery')`;
  });

const temporaryDatabase = Layer.unwrap(
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({
      prefix: "t3-gerrit-migrations-",
    });
    return NodeSqliteClient.layer({
      filename: path.join(directory, "statev2.sqlite"),
    });
  }),
).pipe(Layer.provide(NodeServices.layer));

const gerritData = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return {
    clones: yield* sql`SELECT * FROM gerrit_pending_clones`,
    attempts: yield* sql`SELECT * FROM gerrit_pending_clone_attempts`,
  };
});

const schema = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql`SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY name`;
});

describe("runMigrations", () => {
  it.effect.each([97, 102, 103, 106, 111])(
    "replays upstream migrations over legacy Gerrit id %s without losing pending clones",
    (legacyId) =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* legacyGerritDatabase(legacyId);
        const beforeData = yield* gerritData;
        const earlierHistory =
          yield* sql`SELECT * FROM effect_sql_migrations WHERE migration_id < ${legacyId} ORDER BY migration_id`;
        assert.deepStrictEqual(
          yield* runMigrations(),
          migrationManifest.filter(([id]) => id >= legacyId),
        );
        assert.deepStrictEqual(yield* history, migrationManifest);
        assert.deepStrictEqual(yield* gerritData, beforeData);
        assert.deepStrictEqual(
          yield* sql`SELECT * FROM effect_sql_migrations WHERE migration_id < ${legacyId} ORDER BY migration_id`,
          earlierHistory,
        );
        const upgradedSchema = yield* schema;
        const freshSchema = yield* runMigrations().pipe(
          Effect.andThen(schema),
          Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" })),
        );
        assert.deepStrictEqual(upgradedSchema, freshSchema);
        yield* sql`PRAGMA query_only = ON`;
        assert.deepStrictEqual(yield* runMigrations(), []);
        assert.deepStrictEqual(yield* gerritData, beforeData);
      }).pipe(Effect.provide(temporaryDatabase)),
  );

  it.effect("keeps the legacy ledger when an unrelated collision rejects the upgrade", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* legacyGerritDatabase(103);
      yield* sql`UPDATE effect_sql_migrations SET name = 'Unrelated' WHERE migration_id = 102`;
      const beforeHistory = yield* history;
      const beforeSchema = yield* schema;
      const beforeData = yield* gerritData;
      const exit = yield* Effect.exit(runMigrations());
      assert.isTrue(Exit.isFailure(exit));
      assert.include(String(exit), "102_ThreadItemCounts (recorded: Unrelated)");
      assert.deepStrictEqual(yield* history, beforeHistory);
      assert.deepStrictEqual(yield* schema, beforeSchema);
      assert.deepStrictEqual(yield* gerritData, beforeData);
    }).pipe(Effect.provide(temporaryDatabase)),
  );

  it.effect("resumes an upgrade stopped before the current Gerrit migration", () =>
    Effect.gen(function* () {
      yield* legacyGerritDatabase(103);
      const beforeData = yield* gerritData;
      const beforeHistory = yield* history;
      assert.deepStrictEqual(yield* runMigrations({ toMigrationInclusive: 102 }), []);
      assert.deepStrictEqual(yield* history, beforeHistory);
      assert.deepStrictEqual(
        yield* runMigrations({ toMigrationInclusive: 133 }),
        migrationManifest.filter(([id]) => id >= 103 && id <= 133),
      );
      assert.deepStrictEqual(yield* gerritData, beforeData);
      assert.deepStrictEqual(yield* runMigrations(), [[9001, "GerritPendingClones"]]);
      assert.deepStrictEqual(yield* history, migrationManifest);
      assert.deepStrictEqual(yield* gerritData, beforeData);
    }).pipe(Effect.provide(temporaryDatabase)),
  );

  it.effect("adds pending clone recovery tables", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 133 });
      assert.deepStrictEqual(yield* runMigrations(), [[9001, "GerritPendingClones"]]);
      const tables = yield* sql<{ readonly name: string }>`
        SELECT name FROM sqlite_schema WHERE name IN ('gerrit_pending_clones', 'gerrit_pending_clone_attempts') ORDER BY name
      `;
      assert.deepStrictEqual(
        tables.map((row) => row.name),
        ["gerrit_pending_clone_attempts", "gerrit_pending_clones"],
      );
      yield* sql`INSERT INTO gerrit_pending_clones (project_id, destination_path, installation, gerrit_project, snapshot, gate_operation_id) VALUES ('p', '/p', 'i', 'g', '{}', 'gate')`;
      yield* sql`INSERT INTO gerrit_pending_clone_attempts (project_id, recovery_path) VALUES ('p', '/recovery')`;
      assert.deepStrictEqual(yield* runMigrations(), []);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
  it.effect("runs an upstream id that is still unrecorded below a recorded fork id", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 132 });
      yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (9001, 'GerritPendingClones')`;
      assert.deepStrictEqual(yield* runMigrations(), [[133, "StripStoredToolOutputImageBytes"]]);
      assert.deepStrictEqual(yield* history, migrationManifest);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
  it.effect("replays every legacy Gerrit row at once and keeps the Gerrit data", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 96 });
      yield* sql`CREATE TABLE gerrit_pending_clones (
    project_id TEXT PRIMARY KEY NOT NULL,
    destination_path TEXT NOT NULL UNIQUE,
    installation TEXT NOT NULL,
    gerrit_project TEXT NOT NULL,
    uncertain INTEGER NOT NULL DEFAULT 0 CHECK (uncertain IN (0, 1)),
    snapshot TEXT NOT NULL,
    gate_operation_id TEXT
  )`;
      yield* sql`CREATE TABLE gerrit_pending_clone_attempts (
    project_id TEXT NOT NULL REFERENCES gerrit_pending_clones(project_id) ON DELETE CASCADE,
    recovery_path TEXT NOT NULL,
    PRIMARY KEY (project_id, recovery_path)
  )`;
      for (const id of [97, 102, 103, 106, 111, 120]) {
        yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (${id}, 'GerritPendingClones')`;
      }
      yield* sql`INSERT INTO gerrit_pending_clones VALUES ('p', '/p', 'i', 'g', 1, '{"saved":true}', 'gate')`;
      const beforeData = yield* gerritData;
      assert.deepStrictEqual(
        yield* runMigrations(),
        migrationManifest.filter(([id]) => id >= 97),
      );
      assert.deepStrictEqual(yield* history, migrationManifest);
      assert.deepStrictEqual(yield* gerritData, beforeData);
      assert.deepStrictEqual(yield* runMigrations(), []);
    }).pipe(Effect.provide(temporaryDatabase)),
  );

  it.effect(
    "repairs a fork-recorded Gerrit row even when every manifest id is already recorded",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations();
        yield* sql`DELETE FROM effect_sql_migrations WHERE migration_id = 97`;
        yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (97, 'GerritPendingClones')`;
        assert.deepStrictEqual(yield* runMigrations(), [[97, "IssueTrackerBindings"]]);
        assert.deepStrictEqual(yield* history, migrationManifest);
      }).pipe(Effect.provide(temporaryDatabase)),
  );

  it.effect("refuses to drop a legacy Gerrit row whose tables are not the frozen schema", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 96 });
      yield* sql`CREATE TABLE gerrit_pending_clones (
    project_id TEXT PRIMARY KEY NOT NULL,
    destination_path TEXT NOT NULL UNIQUE,
    installation TEXT NOT NULL,
    gerrit_project TEXT NOT NULL,
    uncertain INTEGER NOT NULL DEFAULT 0,
    snapshot TEXT NOT NULL,
    gate_operation_id TEXT
  )`;
      yield* sql`CREATE TABLE gerrit_pending_clone_attempts (
    project_id TEXT NOT NULL REFERENCES gerrit_pending_clones(project_id) ON DELETE CASCADE,
    recovery_path TEXT NOT NULL,
    PRIMARY KEY (project_id, recovery_path)
  )`;
      yield* sql`INSERT INTO effect_sql_migrations (migration_id, name) VALUES (97, 'GerritPendingClones')`;
      const before = yield* history;
      const exit = yield* Effect.exit(runMigrations());
      assert.isTrue(Exit.isFailure(exit));
      assert.include(String(exit), "unexpected schema");
      assert.deepStrictEqual(yield* history, before);
    }).pipe(Effect.provide(temporaryDatabase)),
  );

  it.effect("refuses to start when another migration took a V2 id", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 54 });
      yield* sql`
        INSERT INTO effect_sql_migrations (migration_id, name) VALUES (55, 'FutureMainMigration')
      `;
      const before = yield* history;

      assert.deepStrictEqual(yield* runMigrations({ toMigrationInclusive: 54 }), []);
      const exit = yield* Effect.exit(runMigrations());

      assert.isTrue(Exit.isFailure(exit));
      assert.include(String(exit), "55_OrchestrationV2 (recorded: FutureMainMigration)");
      assert.deepStrictEqual(yield* history, before);
      assert.strictEqual(yield* v2TableCount, 0);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect(
    "runs the pending V2 migrations when a later id this build does not know is recorded",
    () =>
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient;
        yield* runMigrations({ toMigrationInclusive: 54 });
        yield* sql`
        INSERT INTO effect_sql_migrations (migration_id, name)
        VALUES (${newerMigrationId}, 'FutureMainMigration')
      `;

        assert.deepStrictEqual(yield* runMigrations(), v2Migrations);
        assert.isTrue((yield* v2TableCount) > 0);
      }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("upgrades a database at exactly 54, then rechecks it without a write lock", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 54 });
      assert.deepStrictEqual(yield* runMigrations(), v2Migrations);
      assert.deepStrictEqual(yield* history, migrationManifest);
      assert.isAbove(yield* v2TableCount, 0);

      // query_only rejects BEGIN IMMEDIATE, which CLI startup would otherwise take on the live database.
      yield* sql`PRAGMA query_only = ON`;
      assert.deepStrictEqual(yield* runMigrations(), []);
      assert.deepStrictEqual(yield* history, migrationManifest);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("keeps the migrations that finished before a later one failed", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 81 });
      yield* sql`CREATE TABLE orchestration_v2_projection_turn_item_counts (thread_id TEXT)`;

      const exit = yield* Effect.exit(runMigrations());

      assert.isTrue(Exit.isFailure(exit));
      assert.deepStrictEqual(
        yield* history,
        migrationManifest.filter(([id]) => id <= 84),
      );
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("still starts after a newer build recorded a later V2 migration", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations();
      yield* sql`
        INSERT INTO effect_sql_migrations (migration_id, name)
        VALUES (${newerMigrationId}, 'NewerV2Migration')
      `;

      assert.deepStrictEqual(yield* runMigrations(), []);
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );

  it.effect("strips image bytes stored before #49136 from tool rows with a viewedImagePath", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* runMigrations({ toMigrationInclusive: 131 });
      const data = "iVBORw0KGgo".padEnd(4096, "A");
      const payload = {
        id: "item-read",
        threadId: "thread-1",
        type: "dynamic_tool",
        status: "completed",
        toolName: "Read",
        viewedImagePath: "/repo/shot.png",
        input: { file_path: "/repo/shot.png" },
        output: {
          content: [{ type: "image", source: { type: "base64", data, media_type: "image/png" } }],
          structuredContent: { type: "image", file: { type: "image/png", sizeBytes: 3072 } },
        },
      };
      yield* sql`
        INSERT INTO orchestration_v2_projection_turn_items (
          turn_item_id, thread_id, ordinal, type, status, updated_at, payload_json
        )
        VALUES (
          'item-read', 'thread-1', 1, 'dynamic_tool', 'completed',
          '2026-12-01T00:00:00.000Z', ${JSON.stringify(payload)}
        )
      `;
      yield* sql`
        INSERT INTO orchestration_events (
          event_id, aggregate_kind, stream_id, stream_version, event_type, occurred_at,
          command_id, causation_event_id, correlation_id, actor_kind, payload_json, metadata_json,
          application_event_version
        )
        VALUES (
          'event-read', 'thread', 'thread-1', 0, 'turn-item.updated', '2026-12-01T00:00:00.000Z',
          NULL, NULL, NULL, 'provider', ${JSON.stringify(payload)}, '{}', 2
        )
      `;

      yield* runMigrations();

      const [row] = yield* sql<{ readonly payload_json: string }>`
        SELECT payload_json FROM orchestration_v2_projection_turn_items
        WHERE turn_item_id = 'item-read'
      `;
      const source = JSON.parse(row!.payload_json).output.content[0].source;
      assert.isUndefined(source.data);
      assert.strictEqual(source.sizeBytes, 3072);
      const [event] = yield* sql<{ readonly payload_json: string }>`
        SELECT payload_json FROM orchestration_events WHERE event_id = 'event-read'
      `;
      assert.deepStrictEqual(JSON.parse(event!.payload_json), JSON.parse(row!.payload_json));
    }).pipe(Effect.provide(NodeSqliteClient.layer({ filename: ":memory:" }))),
  );
});

// The npm launcher reads the highest migration id from these file names.
it.effect("registers every migration file", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const dir = path.join(import.meta.dirname, "Migrations");
    const files = (yield* fs.readDirectory(dir)).flatMap((name) => {
      const match = /^(\d+)_(\w+)\.ts$/.exec(name);
      return match ? [[Number(match[1]), match[2]] as const] : [];
    });
    assert.deepStrictEqual(
      files.toSorted(([a], [b]) => a - b),
      migrationManifest,
    );
  }).pipe(Effect.provide(NodeServices.layer)),
);

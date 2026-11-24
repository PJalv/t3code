import * as Effect from "effect/Effect";
import * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

// Frozen from the pre-rebase 097_GerritPendingClones migration; compared by exact DDL text.
const legacyTables = [
  `CREATE TABLE gerrit_pending_clones (
    project_id TEXT PRIMARY KEY NOT NULL,
    destination_path TEXT NOT NULL UNIQUE,
    installation TEXT NOT NULL,
    gerrit_project TEXT NOT NULL,
    uncertain INTEGER NOT NULL DEFAULT 0 CHECK (uncertain IN (0, 1)),
    snapshot TEXT NOT NULL,
    gate_operation_id TEXT
  )`,
  `CREATE TABLE gerrit_pending_clone_attempts (
    project_id TEXT NOT NULL REFERENCES gerrit_pending_clones(project_id) ON DELETE CASCADE,
    recovery_path TEXT NOT NULL,
    PRIMARY KEY (project_id, recovery_path)
  )`,
];

// Exact DDL also checks defaults, CHECK/UNIQUE constraints and the cascading foreign key.
const assertLegacyGerritSchema = Effect.fn("assertLegacyGerritSchema")(function* () {
  const sql = yield* SqlClient.SqlClient;
  const objects = yield* sql<{ readonly type: string; readonly sql: string | null }>`
    SELECT type, sql FROM sqlite_schema
    WHERE tbl_name IN ('gerrit_pending_clones', 'gerrit_pending_clone_attempts')
  `;
  const definitions = objects.filter((row) => row.type === "table").map((row) => row.sql);
  if (
    definitions.length !== 2 ||
    !legacyTables.every((ddl) => definitions.includes(ddl)) ||
    objects.some((row) => row.type !== "table" && (row.type !== "index" || row.sql !== null))
  ) {
    return yield* new Migrator.MigrationError({
      kind: "BadState",
      message: "Cannot upgrade a legacy Gerrit pending-clone migration with an unexpected schema.",
    });
  }
});

// Drop a Gerrit ledger row recorded under any other id (older fork builds used upstream ids) so the
// current id records it and upstream's id then runs; the migration itself adopts existing tables.
export const reconcileGerritMigration = Effect.fn("reconcileGerritMigration")(function* (
  currentId: number,
  validate: Effect.Effect<void, Migrator.MigrationError | SqlError, SqlClient.SqlClient>,
  throughId?: number,
) {
  const sql = yield* SqlClient.SqlClient;
  const tables = yield* sql`
    SELECT name FROM sqlite_schema WHERE type = 'table' AND name = 'effect_sql_migrations'
  `;
  if (tables.length === 0) return;
  const legacy = yield* sql`
    SELECT migration_id FROM effect_sql_migrations
    WHERE name = 'GerritPendingClones' AND migration_id <> ${currentId}
      AND migration_id <= ${throughId ?? Number.MAX_SAFE_INTEGER}
  `;
  if (legacy.length === 0) return;
  // A rejected history must leave the ledger intact for the previous build.
  yield* sql.withTransaction(
    Effect.gen(function* () {
      yield* assertLegacyGerritSchema();
      yield* sql`
        DELETE FROM effect_sql_migrations
        WHERE name = 'GerritPendingClones' AND migration_id <> ${currentId}
          AND migration_id <= ${throughId ?? Number.MAX_SAFE_INTEGER}
      `;
      yield* validate;
    }),
  );
});

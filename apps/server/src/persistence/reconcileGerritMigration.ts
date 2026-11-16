import * as Effect from "effect/Effect";
import type * as Migrator from "effect/sql/Migrator";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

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
      yield* sql`
        DELETE FROM effect_sql_migrations
        WHERE name = 'GerritPendingClones' AND migration_id <> ${currentId}
          AND migration_id <= ${throughId ?? Number.MAX_SAFE_INTEGER}
      `;
      yield* validate;
    }),
  );
});

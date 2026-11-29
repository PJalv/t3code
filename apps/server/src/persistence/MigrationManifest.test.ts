import { assert, it } from "@effect/vitest";

import { migrationManifest } from "./Migrations.ts";

// Highest id upstream owns. Bump it only when a rebase brings in upstream migrations;
// a fork-only migration must never land at or below 8999 (see migration-guard.sh).
const UPSTREAM_MAX_MIGRATION_ID = 121;
const FORK_FIRST_ID = 9000;
const FORK_LAST_ID = 9999;

const upstreamEntries = migrationManifest.filter(([id]) => id < FORK_FIRST_ID);
const forkEntries = migrationManifest.filter(([id]) => id >= FORK_FIRST_ID);

it("lists every migration id and name once", () => {
  assert.strictEqual(new Set(migrationManifest.map(([id]) => id)).size, migrationManifest.length);
  assert.strictEqual(
    new Set(migrationManifest.map(([, name]) => name)).size,
    migrationManifest.length,
  );
});

it("keeps ids below 9000 exactly the contiguous upstream range", () => {
  assert.deepStrictEqual(
    upstreamEntries.map(([id]) => id),
    Array.from({ length: UPSTREAM_MAX_MIGRATION_ID }, (_, index) => index + 1),
  );
});

it("keeps fork-only migrations inside 9000-9999", () => {
  assert.isAbove(forkEntries.length, 0);
  for (const [id, name] of forkEntries) {
    assert.isAtMost(id, FORK_LAST_ID, `${id}_${name} is outside the fork range`);
  }
});

it("lists the manifest in ascending id order", () => {
  const ids = migrationManifest.map(([id]) => id);
  assert.deepStrictEqual(
    ids,
    ids.toSorted((a, b) => a - b),
  );
});

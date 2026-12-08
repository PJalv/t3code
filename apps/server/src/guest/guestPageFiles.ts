import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";

import { resolveGuestPageFile } from "../assets/AssetAccess.ts";
import {
  guestPageFileKind,
  guestPageReferences,
  normalizeGuestPagePath,
  resolveGuestPageReference,
} from "./guestPageReferences.ts";

/** Bounds how far one request reads, however many files the pages name. */
const MAX_FILES_PER_REQUEST = 400;
const MAX_PARSED_BYTES = 2 * 1024 * 1024;
const REFERENCE_CACHE_LIMIT = 512;

// Keyed by file, modification time, and size, so an edit is read again.
const referenceCache = new Map<string, ReadonlyArray<string>>();

const fileReferences = Effect.fn("guestPageFiles.fileReferences")(function* (
  file: string,
  kind: "html" | "css" | "js",
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const info = yield* fileSystem.stat(file).pipe(Effect.option);
  if (Option.isNone(info) || Number(info.value.size) > MAX_PARSED_BYTES) return [];
  const modifiedAt = Option.getOrUndefined(info.value.mtime)?.getTime() ?? 0;
  const key = `${file}\0${modifiedAt}\0${info.value.size}`;
  const cached = referenceCache.get(key);
  if (cached !== undefined) return cached;
  const text = yield* fileSystem.readFileString(file).pipe(Effect.option);
  const references = Option.isNone(text) ? [] : guestPageReferences(text.value, kind);
  if (referenceCache.size >= REFERENCE_CACHE_LIMIT) referenceCache.clear();
  referenceCache.set(key, references);
  return references;
});

/** The workspace path a page URL names after its token, or null when it cannot be one. */
export function guestPageRequestPath(encoded: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(encoded);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  return normalizeGuestPagePath(decoded);
}

/**
 * The file a guest may load at `requested`: one of the shared pages, or a file those pages name,
 * directly or through the styles and scripts they load. Null for anything else.
 */
export const guestPageFile = Effect.fn("guestPageFiles.guestPageFile")(function* (input: {
  readonly workspaceRoot: string;
  readonly pages: ReadonlyArray<string>;
  readonly requested: string;
}) {
  const { workspaceRoot, pages, requested } = input;
  const resolve = (relativePath: string) => resolveGuestPageFile({ workspaceRoot, relativePath });
  if (guestPageFileKind(requested) === "html") {
    return pages.includes(requested) ? yield* resolve(requested) : null;
  }
  const seen = new Set<string>();
  const queue = [...pages];
  while (queue.length > 0 && seen.size < MAX_FILES_PER_REQUEST) {
    const relativePath = queue.shift()!;
    if (seen.has(relativePath)) continue;
    seen.add(relativePath);
    const kind = guestPageFileKind(relativePath);
    // A page links to other pages, but only the shared ones open.
    if (kind === "html" && !pages.includes(relativePath)) continue;
    const file = yield* resolve(relativePath);
    if (file === null) continue;
    if (relativePath === requested) return file;
    if (kind === "other") continue;
    // A script's imports resolve against the script, but the URLs it fetches or assigns
    // resolve against the page that runs it.
    const bases = kind === "js" ? [relativePath, ...pages] : [relativePath];
    for (const url of yield* fileReferences(file, kind)) {
      for (const base of bases) {
        const target = resolveGuestPageReference(base, url);
        if (target !== null && !seen.has(target)) queue.push(target);
      }
    }
  }
  return null;
});

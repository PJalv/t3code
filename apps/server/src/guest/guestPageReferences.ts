/**
 * Files a shared page names in its markup, styles, and scripts. A guest can load only these,
 * found by reading the shared pages and, in turn, the styles and scripts they name. A URL a
 * script builds at run time is not found, so it does not load.
 */

const ATTRIBUTE_URL =
  /\b(?:src|href|poster|data|background)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const SRCSET = /\b(?:srcset|imagesrcset)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi;
const CSS_IMPORT = /@import\s+(?:"([^"]*)"|'([^']*)')/gi;
const MODULE_SPECIFIER =
  /(?:\bimport|\bexport)\s*(?:[^"'`;]*?\bfrom\s*)?\(?\s*(["'])([^"'\n]+)\1|\bimport\s*\(\s*(["'])([^"'\n]+)\3\s*\)/g;
/** A quoted path a script fetches, such as `fetch("data/items.json")`. */
const QUOTED_FILE = /(["'`])([^"'`\s<>(){}]+\.[a-z0-9]{1,8})(?:[?#][^"'`\s<>]*)?\1/gi;

export type GuestPageFileKind = "html" | "css" | "js" | "other";

/**
 * `path` with `.` and `..` segments applied, or null when it climbs above its start or is
 * absolute.
 */
export function normalizeGuestPagePath(path: string): string | null {
  if (path.startsWith("/")) return null;
  const segments: Array<string> = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.pop() === undefined) return null;
    } else {
      segments.push(segment);
    }
  }
  return segments.length === 0 ? null : segments.join("/");
}

export function guestPageFileKind(filePath: string): GuestPageFileKind {
  const extension = /\.[^./]*$/.exec(filePath)?.[0].toLowerCase() ?? "";
  if (extension === ".html" || extension === ".htm") return "html";
  if (extension === ".css") return "css";
  if (extension === ".js" || extension === ".mjs") return "js";
  return "other";
}

const firstGroup = (match: RegExpMatchArray) =>
  match.slice(1).find((group) => group !== undefined && group !== "");

function srcsetUrls(value: string): ReadonlyArray<string> {
  return value
    .split(",")
    .map((candidate) => candidate.trim().split(/\s+/)[0] ?? "")
    .filter((url) => url !== "");
}

/** The raw URLs a file names, before they are resolved. */
export function guestPageReferences(text: string, kind: GuestPageFileKind): ReadonlyArray<string> {
  const urls: Array<string> = [];
  const collect = (pattern: RegExp) => {
    for (const match of text.matchAll(pattern)) {
      const url = firstGroup(match);
      if (url !== undefined) urls.push(url);
    }
  };
  if (kind === "html") {
    collect(ATTRIBUTE_URL);
    for (const match of text.matchAll(SRCSET)) {
      const value = firstGroup(match);
      if (value !== undefined) urls.push(...srcsetUrls(value));
    }
  }
  if (kind === "html" || kind === "css") {
    collect(CSS_URL);
    collect(CSS_IMPORT);
  }
  if (kind === "html" || kind === "js") {
    for (const match of text.matchAll(MODULE_SPECIFIER)) {
      const url = match[2] ?? match[4];
      if (url !== undefined) urls.push(url);
    }
    for (const match of text.matchAll(QUOTED_FILE)) {
      if (match[2] !== undefined) urls.push(match[2]);
    }
  }
  return urls;
}

/**
 * A URL a file names, as a workspace path, or null when it points elsewhere: another site, a
 * data URL, the server root, or outside the workspace.
 */
export function resolveGuestPageReference(fromPath: string, url: string): string | null {
  let target = url.trim();
  if (target === "" || target.startsWith("#") || target.startsWith("/")) return null;
  // A scheme (`https:`, `data:`, `javascript:`) names something outside the workspace.
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null;
  target = target.replace(/[?#].*$/, "");
  try {
    target = decodeURIComponent(target);
  } catch {
    return null;
  }
  if (target === "" || target.includes("\0") || target.includes("\\")) return null;
  const folder = fromPath.includes("/") ? fromPath.slice(0, fromPath.lastIndexOf("/") + 1) : "";
  return normalizeGuestPagePath(`${folder}${target}`);
}

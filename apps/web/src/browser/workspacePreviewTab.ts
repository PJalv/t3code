import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

const ASSET_GRANT_PATH = /^\/api\/assets\/[^/]+\//;

const GRANT_RENEW_BEFORE_EXPIRY_MS = 2 * 60_000;
// Grants last an hour. A client clock far from the server's would otherwise renew at once, forever.
const GRANT_MIN_HOLD_MS = 3 * 60_000;
const GRANT_MAX_HOLD_MS = 60 * 60_000;

/** When a page loaded under a grant expiring at `expiresAt` must move to a fresh one. */
export function assetGrantRenewAt(expiresAt: number, now: number): number {
  return Math.min(
    Math.max(expiresAt - GRANT_RENEW_BEFORE_EXPIRY_MS, now + GRANT_MIN_HOLD_MS),
    now + GRANT_MAX_HOLD_MS,
  );
}

/** An asset URL split into its signed `/api/assets/<token>/` folder and the page below it. */
function splitAssetUrl(
  url: string,
): { readonly origin: string; readonly grant: string; readonly page: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const grant = ASSET_GRANT_PATH.exec(parsed.pathname)?.[0];
  if (grant === undefined) return null;
  return {
    origin: parsed.origin,
    grant,
    page: `${parsed.pathname.slice(grant.length)}${parsed.search}${parsed.hash}`,
  };
}

export function isAssetPageUrl(url: string): boolean {
  return splitAssetUrl(url) !== null;
}

/**
 * The workspace path of a page a workspace tab shows, from its token-free picked URL
 * (`/api/assets/<page>`): pages resolve below the opened file's folder.
 */
export function workspacePathOfPickedPage(pageUrl: string, entryPath: string): string | null {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(pageUrl).pathname);
  } catch {
    return null;
  }
  const page = /^\/api\/assets\/(.+)$/.exec(pathname)?.[1];
  if (page === undefined) return null;
  return `${entryPath.slice(0, entryPath.lastIndexOf("/") + 1)}${page}`;
}

export interface WorkspaceTabGrant {
  /** The `/api/assets/<token>/` path this client last loaded the tab under. */
  readonly grant: string;
  readonly revision: string | null;
  readonly renewAt: number;
}

// Tab ids are unique per server, and each entry is a few strings, so closed tabs are not pruned.
const grantsByTab = new Map<string, WorkspaceTabGrant>();
const tabKey = (threadRef: ScopedThreadRef, tabId: string) =>
  `${scopedThreadKey(threadRef)}\u0000${tabId}`;

export function readWorkspaceTabGrant(threadRef: ScopedThreadRef, tabId: string) {
  return grantsByTab.get(tabKey(threadRef, tabId));
}

export function recordWorkspaceTabGrant(
  threadRef: ScopedThreadRef,
  tabId: string,
  grant: WorkspaceTabGrant,
): void {
  grantsByTab.set(tabKey(threadRef, tabId), grant);
}

/** The grant an opened page loads under, for `recordWorkspaceTabGrant`. */
export function workspaceTabGrant(
  minted: { readonly url: string; readonly revision: string | null; readonly expiresAt: number },
  now: number,
): WorkspaceTabGrant | null {
  const split = splitAssetUrl(minted.url);
  return split === null
    ? null
    : {
        grant: split.grant,
        revision: minted.revision,
        renewAt: assetGrantRenewAt(minted.expiresAt, now),
      };
}

export type WorkspaceTabStep =
  /** Load the shown page under the minted grant: the file changed, or its grant is ending. */
  | { readonly kind: "load"; readonly url: string; readonly grant: WorkspaceTabGrant }
  /** The grant is ending and the latest mint is the same grant; mint a new one. */
  | { readonly kind: "renew" }
  | { readonly kind: "wait"; readonly grant: WorkspaceTabGrant };

/** What a tab opened from a workspace file does next; null once it shows another site. */
export function workspaceTabStep(input: {
  readonly currentUrl: string;
  readonly known: WorkspaceTabGrant | undefined;
  readonly minted: {
    readonly url: string;
    readonly revision: string | null;
    readonly expiresAt: number;
  };
  readonly now: number;
}): WorkspaceTabStep | null {
  const current = splitAssetUrl(input.currentUrl);
  const fresh = workspaceTabGrant(input.minted, input.now);
  if (current === null || fresh === null) return null;
  // The tab keeps its own origin: another client may reach the same server at another address.
  const load = {
    kind: "load",
    url: `${current.origin}${fresh.grant}${current.page}`,
    grant: fresh,
  } as const;
  const known = input.known?.grant === current.grant ? input.known : undefined;
  // A grant this client did not load, such as after a restart, may be expiring or out of date.
  if (known === undefined)
    return current.grant === fresh.grant ? { kind: "wait", grant: fresh } : load;
  if (known.revision !== fresh.revision) return load;
  if (input.now < known.renewAt) return { kind: "wait", grant: known };
  return known.grant === fresh.grant ? { kind: "renew" } : load;
}

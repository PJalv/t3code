import type { AssetResource, ScopedThreadRef } from "@t3tools/contracts";
import { useEffect, useEffectEvent } from "react";

import { useAssetUrlRefresh, useAssetUrlState } from "~/assets/assetUrls";

import {
  isAssetPageUrl,
  readWorkspaceTabGrant,
  recordWorkspaceTabGrant,
  workspaceTabStep,
} from "./workspacePreviewTab";

const RENEW_RETRY_MS = 60_000;

/**
 * Keeps a Browser tab opened from a workspace HTML file current: it reloads when the page or a
 * file it loaded changes, and moves to a fresh URL before its signed one expires. The tab's
 * revision comes from the same re-mint the inline file viewer uses on each workspace mutation.
 */
export function useWorkspacePreviewTabSync(input: {
  readonly threadRef: ScopedThreadRef;
  readonly tabId: string | null;
  readonly workspacePath: string | undefined;
  readonly currentUrl: string;
  readonly workspaceMutationId: string | null;
  /** Null while this client may not drive the tab. */
  readonly navigate: ((url: string) => void) | null;
}): void {
  const { threadRef, tabId, workspacePath, workspaceMutationId } = input;
  const resource: AssetResource | null =
    // A tab that left the page for another site needs no URL.
    tabId === null || workspacePath === undefined || !isAssetPageUrl(input.currentUrl)
      ? null
      : { _tag: "workspace-file", threadId: threadRef.threadId, path: workspacePath };
  const environmentId = resource === null ? null : threadRef.environmentId;
  const assetUrl = useAssetUrlState(environmentId, resource, workspaceMutationId);
  const refreshAssetUrl = useAssetUrlRefresh(environmentId, resource);
  const mintedUrl = assetUrl._tag === "Success" && !assetUrl.waiting ? assetUrl.url : null;
  const mintedExpiresAt = assetUrl._tag === "Success" ? assetUrl.expiresAt : 0;
  // Servers without file revisions fall back to the mutation, as the inline viewer does.
  const mintedRevision =
    (assetUrl._tag === "Success" ? assetUrl.fileRevision : undefined) ?? workspaceMutationId;
  const canNavigate = input.navigate !== null;

  /** Returns when to look again. */
  const step = useEffectEvent(
    (
      currentUrl: string,
      minted: {
        readonly url: string;
        readonly revision: string | null;
        readonly expiresAt: number;
      },
    ): number | undefined => {
      const navigate = input.navigate;
      if (tabId === null || navigate === null) return undefined;
      const now = Date.now();
      const next = workspaceTabStep({
        currentUrl,
        known: readWorkspaceTabGrant(threadRef, tabId),
        minted,
        now,
      });
      if (next === null) return undefined;
      if (next.kind === "renew") {
        void refreshAssetUrl().catch(() => undefined);
        return now + RENEW_RETRY_MS;
      }
      recordWorkspaceTabGrant(threadRef, tabId, next.grant);
      if (next.kind === "load") {
        navigate(next.url);
        return undefined;
      }
      return next.grant.renewAt;
    },
  );

  const currentUrl = input.currentUrl;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- navigates the browser tab when its workspace file changes or its signed URL nears expiry
  useEffect(() => {
    if (!canNavigate || mintedUrl === null) return;
    const minted = { url: mintedUrl, revision: mintedRevision, expiresAt: mintedExpiresAt };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => {
      const wakeAt = step(currentUrl, minted);
      if (wakeAt !== undefined) timer = setTimeout(run, wakeAt - Date.now());
    };
    run();
    return () => clearTimeout(timer);
  }, [canNavigate, currentUrl, mintedUrl, mintedRevision, mintedExpiresAt]);
}

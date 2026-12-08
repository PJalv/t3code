import {
  type GuestPagePick,
  guestPagePickModeMessage,
  readGuestPagePick,
} from "@t3tools/shared/guestPagePick";
import {
  type FilePreviewScroll,
  filePreviewRestoreScrollMessage,
  readFilePreviewScroll,
} from "@t3tools/shared/htmlRender";
import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts";
import { resolveActiveThreadRun } from "@t3tools/client-runtime/state/thread-workflows";
import { useGT } from "gt-react";
import { ExternalLinkIcon, MousePointerClickIcon, RotateCwIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { Button } from "../ui/button";

export interface GuestPagePickedElement {
  /** The shared page the element is on, as a workspace path. */
  readonly page: string;
  readonly pick: GuestPagePick;
}

/**
 * Changes when the agent finishes a file edit or a run, which is when a shared page may look
 * different. Edits made by commands show only when their run ends.
 */
export function guestPagesRevision(
  projection: Pick<OrchestrationV2ThreadProjection, "runs" | "visibleTurnItems">,
): string {
  const edit = projection.visibleTurnItems.findLast(
    (row) => row.item.type === "file_change" && row.item.status === "completed",
  );
  const active = resolveActiveThreadRun(projection);
  const finished = projection.runs.findLast((run) => run !== active);
  return `${edit?.item.id ?? ""}:${finished?.id ?? ""}`;
}

/**
 * A workspace page the owner shared, as the guest sees it. The server sends it with a sandbox CSP
 * and the frame is sandboxed too, so its scripts run in an opaque origin and cannot use the
 * guest's session. It reloads when `revision` changes and keeps its scroll position.
 */
export function GuestPageFrame({
  pagesUrl,
  pages,
  page,
  revision,
  onSelectPage,
  onClose,
  onPick,
}: {
  readonly pagesUrl: string;
  readonly pages: ReadonlyArray<string>;
  readonly page: string;
  readonly revision: string;
  readonly onSelectPage: (page: string) => void;
  readonly onClose: () => void;
  readonly onPick: (picked: GuestPagePickedElement) => void;
}) {
  const gt = useGT();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const scrollRef = useRef<FilePreviewScroll | null>(null);
  const reloadedRef = useRef(false);
  const [picking, setPicking] = useState(false);
  const url = `${pagesUrl}${page.split("/").map(encodeURIComponent).join("/")}`;

  const post = (message: unknown) => frameRef.current?.contentWindow?.postMessage(message, "*");
  const reload = () => {
    const frame = frameRef.current;
    if (frame === null) return;
    reloadedRef.current = true;
    // Assigning `src` navigates again even when it is unchanged.
    frame.src = url;
  };
  const togglePicking = () => {
    const next = !picking;
    setPicking(next);
    post(guestPagePickModeMessage(next));
  };
  const onLoad = useStableCallback(() => {
    if (reloadedRef.current && scrollRef.current !== null) {
      post(filePreviewRestoreScrollMessage(scrollRef.current));
    }
    reloadedRef.current = false;
    if (picking) post(guestPagePickModeMessage(true));
  });
  const onMessage = useStableCallback((event: MessageEvent) => {
    if (event.source === null || event.source !== frameRef.current?.contentWindow) return;
    const scroll = readFilePreviewScroll(event.data);
    if (scroll !== undefined) {
      scrollRef.current = scroll;
      return;
    }
    const pick = readGuestPagePick(event.data);
    if (pick === undefined) return;
    setPicking(false);
    if (pick === null) return;
    const shown = pick.path.startsWith(pagesUrl)
      ? decodeURIComponent(pick.path.slice(pagesUrl.length))
      : page;
    onPick({ page: pages.includes(shown) ? shown : page, pick });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window message listener for the page's scroll reports and picks
  useEffect(() => {
    const listener = (event: MessageEvent) => onMessage(event);
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [onMessage]);

  // The first value is the page as loaded; each later one means the files may have changed.
  const shownRevision = useRef(revision);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reloads the iframe when the shared thread reports new file edits
  useEffect(() => {
    if (shownRevision.current === revision) return;
    shownRevision.current = revision;
    reload();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- only a new revision reloads; `reload` reads the current page URL.
  }, [revision]);

  return (
    <section
      aria-label={gt`Shared page`}
      className="flex min-h-0 min-w-0 flex-col border-border max-lg:h-[45dvh] max-lg:border-b lg:w-1/2 lg:border-e"
    >
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1.5">
        <select
          aria-label={gt`Shared page`}
          value={page}
          onChange={(event) => {
            scrollRef.current = null;
            setPicking(false);
            onSelectPage(event.target.value);
          }}
          className="min-w-0 flex-1 truncate bg-transparent font-mono text-xs outline-none"
        >
          {pages.map((path) => (
            <option key={path} value={path}>
              {path}
            </option>
          ))}
        </select>
        <Button
          size="xs"
          variant={picking ? "secondary" : "ghost-muted"}
          aria-pressed={picking}
          onClick={togglePicking}
        >
          <MousePointerClickIcon />
          {picking ? gt`Click an element` : gt`Pick element`}
        </Button>
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Reload page`} onClick={reload}>
          <RotateCwIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Open page in a new tab`}
          render={<a href={url} target="_blank" rel="noopener noreferrer" />}
        >
          <ExternalLinkIcon />
        </Button>
        <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close page`} onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <iframe
        key={page}
        ref={frameRef}
        src={url}
        title={page}
        sandbox="allow-scripts allow-forms allow-popups allow-downloads"
        onLoad={onLoad}
        className="block min-h-0 w-full flex-1 bg-white"
      />
    </section>
  );
}

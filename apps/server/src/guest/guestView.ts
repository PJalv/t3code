import {
  guestSharePages,
  type GuestShareView,
  type GuestThreadModel,
  type OrchestrationV2AppThread,
  type ServerProvider,
} from "@t3tools/contracts";

/** The thread's model as the owner's composer labels it, from the configured providers. */
export function guestThreadModel(
  selection: OrchestrationV2AppThread["modelSelection"],
  providers: ReadonlyArray<Pick<ServerProvider, "instanceId" | "driver" | "models">>,
): GuestThreadModel {
  const provider = providers.find((candidate) => candidate.instanceId === selection.instanceId);
  const model = provider?.models.find((candidate) => candidate.slug === selection.model);
  return {
    driver: provider?.driver ?? null,
    name: model?.name ?? selection.model,
    ...(model?.shortName === undefined ? {} : { shortName: model.shortName }),
    ...(model?.subProvider === undefined ? {} : { subProvider: model.subProvider }),
  };
}

/**
 * The share as its guest sees it, or null before anyone has joined. `viewerName` is the name the
 * viewing browser joined with, when its session carries one.
 */
export function guestShareView(
  thread: OrchestrationV2AppThread,
  model: GuestThreadModel,
  viewerName: string | null = null,
): GuestShareView | null {
  const share = thread.guestShare;
  if (!share || share.guestName === null) return null;
  const pages = guestSharePages(share).map((page) => page.path);
  return {
    shareId: share.id,
    title: thread.title,
    guestName: share.guestName,
    expiresAt: share.expiresAt,
    messages: share.messages,
    model,
    ...(share.trust === undefined ? {} : { trust: share.trust }),
    ...(viewerName === null || viewerName.trim() === "" ? {} : { viewerName: viewerName.trim() }),
    ...(pages.length === 0 ? {} : { pages }),
  };
}

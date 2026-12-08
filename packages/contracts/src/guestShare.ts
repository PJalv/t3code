import * as Schema from "effect/Schema";

import { ChatAttachment } from "./chatAttachment.ts";
import {
  GuestMessageId,
  GuestShareId,
  IsoDateTime,
  PositiveInt,
  RuntimeRequestId,
  ThreadId,
  TrimmedNonEmptyString,
  TrimmedString,
} from "./baseSchemas.ts";
import { ProviderUserInputAnswers } from "./providerPolicy.ts";

/**
 * A guest share lets up to `maxGuests` unauthenticated browsers watch a thread and send messages
 * (see `GuestShareTrust`). The thread projection holds this public state; credentials are derived
 * from the share id with a server key and never stored.
 */
export const GUEST_SHARE_TTL_MS = 24 * 60 * 60 * 1000;
export const GUEST_MESSAGE_MAX_LENGTH = 4_000;
export const GUEST_NAME_MAX_LENGTH = 40;
export const GUEST_PENDING_MESSAGE_LIMIT = 3;
/** Resolved messages kept so the guest can see what happened to what they sent. */
export const GUEST_RESOLVED_MESSAGE_LIMIT = 20;
/** Files a guest can attach to one message, and their total size. */
export const GUEST_MESSAGE_MAX_ATTACHMENTS = 4;
export const GUEST_MESSAGE_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** Total size of the files in a share's waiting messages, so a guest cannot fill the disk. */
export const GUEST_PENDING_ATTACHMENT_BYTES_LIMIT = 20 * 1024 * 1024;
/** How many people one link can admit. */
export const GUEST_SHARE_MAX_GUESTS = 10;

/**
 * `approve`: the owner sends or dismisses each guest message. `full`: guest messages go straight
 * to the agent, and guests can stop a run and answer the agent's approvals and questions. Neither
 * lets a guest change the thread's model, mode, or settings.
 */
export const GuestShareTrust = Schema.Literals(["approve", "full"]);
export type GuestShareTrust = typeof GuestShareTrust.Type;

export const ThreadGuestMessageStatus = Schema.Literals(["pending", "sent", "dismissed"]);
export type ThreadGuestMessageStatus = typeof ThreadGuestMessageStatus.Type;

export const ThreadGuestMessage = Schema.Struct({
  id: GuestMessageId,
  text: Schema.String,
  status: ThreadGuestMessageStatus,
  submittedAt: IsoDateTime,
  /** The thread's attachments, deleted if the message is dismissed. Absent on older messages. */
  attachments: Schema.optional(Schema.Array(ChatAttachment)),
  /** Who sent it. Absent on older messages, which came from the share's only guest. */
  guestName: Schema.optional(TrimmedNonEmptyString),
});
export type ThreadGuestMessage = typeof ThreadGuestMessage.Type;

/** Workspace HTML pages the owner lets the share's guests open. */
export const GUEST_SHARE_MAX_PAGES = 20;

export const ThreadGuestSharePage = Schema.Struct({
  /** Relative to the thread's workspace, with `/` separators. */
  path: TrimmedNonEmptyString,
  addedAt: IsoDateTime,
});
export type ThreadGuestSharePage = typeof ThreadGuestSharePage.Type;

export const ThreadGuestShare = Schema.Struct({
  id: GuestShareId,
  /** The T3 Connect tunnel hostname the link points at. Guest routes require it to still serve. */
  host: TrimmedNonEmptyString,
  createdAt: IsoDateTime,
  expiresAt: IsoDateTime,
  /** The first guest's name, set when the link is first redeemed. */
  guestName: Schema.NullOr(TrimmedNonEmptyString),
  messages: Schema.Array(ThreadGuestMessage),
  /** Absent on older shares, which are `approve`. */
  trust: Schema.optional(GuestShareTrust),
  /** How many people can join. Absent on older shares, which admit one. */
  maxGuests: Schema.optional(PositiveInt),
  /** Everyone who joined, in order. Absent on older shares, whose only guest is `guestName`. */
  guests: Schema.optional(Schema.Array(TrimmedNonEmptyString)),
  /** Pages guests can open, with the files those pages load. Absent when none were added. */
  pages: Schema.optional(Schema.Array(ThreadGuestSharePage)),
});
export type ThreadGuestShare = typeof ThreadGuestShare.Type;

export const pendingGuestMessageCount = (share: ThreadGuestShare | null | undefined): number =>
  share?.messages.filter((message) => message.status === "pending").length ?? 0;

export const guestShareTrust = (share: Pick<ThreadGuestShare, "trust">): GuestShareTrust =>
  share.trust ?? "approve";

export const guestShareMaxGuests = (share: Pick<ThreadGuestShare, "maxGuests">): number =>
  share.maxGuests ?? 1;

/** Everyone who joined the share, in join order. */
export const guestShareGuestNames = (
  share: Pick<ThreadGuestShare, "guestName" | "guests">,
): ReadonlyArray<string> => share.guests ?? (share.guestName === null ? [] : [share.guestName]);

export const guestSharePages = (
  share: Pick<ThreadGuestShare, "pages"> | null | undefined,
): ReadonlyArray<ThreadGuestSharePage> => share?.pages ?? [];

const GUEST_PAGE_EXTENSION = /\.html?$/i;

/**
 * A page path as a share stores it: relative, `/`-separated, an `.html` or `.htm` file, and with
 * no hidden or parent segments. Null when `path` cannot be one.
 */
export function guestSharePagePath(path: string): string | null {
  const trimmed = path.trim().replace(/^(?:\.\/)+/, "");
  if (trimmed === "" || trimmed.includes("\\") || trimmed.includes("\0")) return null;
  if (trimmed.startsWith("/") || /^[a-zA-Z]:/.test(trimmed)) return null;
  const segments = trimmed.split("/");
  if (segments.some((segment) => segment === "" || segment.startsWith("."))) return null;
  return GUEST_PAGE_EXTENSION.test(trimmed) ? trimmed : null;
}

export const GuestShareCreateInput = Schema.Struct({
  threadId: ThreadId,
  trust: Schema.optional(GuestShareTrust),
  maxGuests: Schema.optional(PositiveInt.check(Schema.isLessThanOrEqualTo(GUEST_SHARE_MAX_GUESTS))),
});
export type GuestShareCreateInput = typeof GuestShareCreateInput.Type;

export const GuestShareCreateResult = Schema.Struct({
  url: TrimmedNonEmptyString,
  share: ThreadGuestShare,
});
export type GuestShareCreateResult = typeof GuestShareCreateResult.Type;

const GUEST_SHARE_CREATE_MESSAGES = {
  disabled: "Guest links are off. Turn them on in Settings > Labs.",
  connect_unavailable:
    "Guest links need a configured HTTPS endpoint or a running T3 Connect tunnel.",
  thread_unavailable: "This thread cannot be shared.",
  read_failed: "Failed to read the shared thread.",
  changed: "The guest link changed while it was being created.",
} as const;

export class GuestShareCreateError extends Schema.TaggedError<GuestShareCreateError>()(
  "GuestShareCreateError",
  {
    reason: Schema.Literals([
      "disabled",
      "connect_unavailable",
      "thread_unavailable",
      "read_failed",
      "changed",
    ]),
  },
) {
  override get message(): string {
    return GUEST_SHARE_CREATE_MESSAGES[this.reason];
  }
}

// The name lands in the agent's attribution line, so it must stay one plain line, and the owner
// reads it, so direction overrides cannot make it look like another name.
const NAME_BREAKING_CHARACTER = /[\p{Cc}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

export const GuestRedeemRequest = Schema.Struct({
  credential: TrimmedNonEmptyString,
  name: TrimmedNonEmptyString.check(
    Schema.isMaxLength(GUEST_NAME_MAX_LENGTH),
    Schema.makeFilter((name) => !NAME_BREAKING_CHARACTER.test(name), {
      description: "a single line of text",
    }),
  ),
});
export type GuestRedeemRequest = typeof GuestRedeemRequest.Type;

/**
 * The fields of a guest message. The page posts them as multipart form data, with each file as a
 * `file` part; text can be empty when files are attached.
 */
export const GuestSubmitRequest = Schema.Struct({
  /** The share the page shows, so a message from a page for a replaced link is refused instead
      of reaching the new one. */
  shareId: GuestShareId,
  text: TrimmedString.check(Schema.isMaxLength(GUEST_MESSAGE_MAX_LENGTH)),
});
export type GuestSubmitRequest = typeof GuestSubmitRequest.Type;

/**
 * A full-trust guest's answer to one of the agent's pending requests: a `decision` for an
 * approval, or `answers` keyed by question id for a question.
 */
export const GuestRespondRequest = Schema.Struct({
  shareId: GuestShareId,
  requestId: RuntimeRequestId,
  /** "Always allow" (`acceptForSession`, `acceptAlways`) changes the owner's settings, so a guest cannot choose it. */
  decision: Schema.optional(Schema.Literals(["accept", "decline", "cancel"])),
  answers: Schema.optional(ProviderUserInputAnswers),
});
export type GuestRespondRequest = typeof GuestRespondRequest.Type;

/** A full-trust guest's request to stop the thread's active run. */
export const GuestStopRequest = Schema.Struct({ shareId: GuestShareId });
export type GuestStopRequest = typeof GuestStopRequest.Type;

export const GUEST_ROUTE_PREFIX = "/api/guest";
/** The guest page and guest routes name the share they mean with this query parameter. */
export const GUEST_SHARE_PARAM = "share";

/**
 * One session cookie per share, so a guest keeps every link they joined on a host, and a page
 * for one share never acts with another share's session.
 */
export const guestSessionCookieName = (shareId: string) => `t3_guest_${shareId}`;
/** Serves one HTML render in the shared thread: `?share=<share id>&item=<turn item id>`. */
export const GUEST_RENDER_ROUTE = `${GUEST_ROUTE_PREFIX}/render`;
/** One item of the shared thread, as an expanded row loads it: `?share=<share id>&item=<id>`. */
export const GUEST_ITEM_ROUTE = `${GUEST_ROUTE_PREFIX}/item`;
/**
 * Older turns of the shared thread, as the owner's "Load earlier turns" pages them:
 * `?share=<share id>&cursor=<history cursor>`.
 */
export const GUEST_HISTORY_ROUTE = `${GUEST_ROUTE_PREFIX}/history`;
/** Server-sent output frames of one command in the shared thread: `?share=<share id>&item=<id>`. */
export const GUEST_COMMAND_OUTPUT_ROUTE = `${GUEST_ROUTE_PREFIX}/command-output`;
/**
 * A file in the shared thread or a guest's waiting message: `?share=<share id>&id=<attachment id>`.
 * Images load inline; other files download.
 */
export const GUEST_ATTACHMENT_ROUTE = `${GUEST_ROUTE_PREFIX}/attachment`;
/**
 * An image file on the host that an agent message in the shared thread embeds:
 * `?share=<share id>&path=<absolute path>`.
 */
export const GUEST_MEDIA_ROUTE = `${GUEST_ROUTE_PREFIX}/media`;
/**
 * A shared page, or a file one loads: `/api/guest/pages/<pages token>/<workspace path>`. The
 * token is in the path because pages run sandboxed, so their requests carry no guest cookie, and
 * relative URLs inside a page keep the path but drop any query.
 */
export const GUEST_PAGES_ROUTE_PREFIX = `${GUEST_ROUTE_PREFIX}/pages`;
/** A full-trust guest stops the active run: `?share=<share id>`, body `GuestStopRequest`. */
export const GUEST_STOP_ROUTE = `${GUEST_ROUTE_PREFIX}/stop`;
/** A full-trust guest answers a pending request: `?share=<share id>`, body `GuestRespondRequest`. */
export const GUEST_RESPOND_ROUTE = `${GUEST_ROUTE_PREFIX}/respond`;

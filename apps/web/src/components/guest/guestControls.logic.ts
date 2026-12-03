import type {
  OrchestrationV2ThreadProjection,
  OrchestrationV2TurnItem,
  RuntimeRequestId,
} from "@t3tools/contracts";

type ApprovalItem = Extract<OrchestrationV2TurnItem, { readonly type: "approval_request" }>;
type QuestionItem = Extract<OrchestrationV2TurnItem, { readonly type: "user_input_request" }>;

/** A request the agent is waiting on, with the item that says what it asks. */
export type GuestPendingRequest =
  | { readonly kind: "approval"; readonly requestId: RuntimeRequestId; readonly item: ApprovalItem }
  | {
      readonly kind: "question";
      readonly requestId: RuntimeRequestId;
      readonly item: QuestionItem;
    };

/**
 * The agent's pending approvals and questions that a guest can answer, oldest first. A request
 * whose item the guest's window does not hold yet is left out until it arrives.
 */
export function guestPendingRequests(
  projection: Pick<OrchestrationV2ThreadProjection, "runtimeRequests" | "turnItems">,
): ReadonlyArray<GuestPendingRequest> {
  const pending = new Set(
    projection.runtimeRequests
      .filter((request) => request.status === "pending")
      .map((request) => request.id),
  );
  if (pending.size === 0) return [];
  return projection.turnItems.flatMap((item): ReadonlyArray<GuestPendingRequest> => {
    if (item.type === "approval_request" && pending.has(item.requestId)) {
      return [{ kind: "approval", requestId: item.requestId, item }];
    }
    if (item.type === "user_input_request" && pending.has(item.requestId)) {
      return [{ kind: "question", requestId: item.requestId, item }];
    }
    return [];
  });
}

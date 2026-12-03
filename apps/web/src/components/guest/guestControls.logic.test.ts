import {
  NodeId,
  RunId,
  RuntimeRequestId,
  TurnItemId,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import { makeThreadProjectionFixture } from "../../test-fixtures";
import { guestPendingRequests } from "./guestControls.logic";

const projection = makeThreadProjectionFixture();
const now = DateTime.makeUnsafe("2026-12-03T10:00:00.000Z");

const base = {
  threadId: projection.thread.id,
  runId: RunId.make("run-1"),
  nodeId: null,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  ordinal: 1,
  status: "pending",
  title: null,
  startedAt: now,
  completedAt: null,
  updatedAt: now,
} as const;

const approval = (id: string): OrchestrationV2TurnItem => ({
  ...base,
  id: TurnItemId.make(`item-${id}`),
  type: "approval_request",
  requestId: RuntimeRequestId.make(id),
  requestKind: "command",
  prompt: "rm -rf build",
});

const question = (id: string): OrchestrationV2TurnItem => ({
  ...base,
  id: TurnItemId.make(`item-${id}`),
  type: "user_input_request",
  requestId: RuntimeRequestId.make(id),
  questions: [{ id: "q1", header: "Pick", question: "Which one?", options: [] }],
});

const request = (
  id: string,
  status: OrchestrationV2RuntimeRequest["status"],
): OrchestrationV2RuntimeRequest => ({
  id: RuntimeRequestId.make(id),
  nodeId: NodeId.make("node-1"),
  providerTurnId: null,
  nativeRequestRef: null,
  kind: "user_input",
  status,
  responseCapability: { type: "message" },
  createdAt: now,
  resolvedAt: null,
});

describe("guestPendingRequests", () => {
  it("lists only requests still pending, with the item that asks them", () => {
    const pending = guestPendingRequests({
      runtimeRequests: [request("a", "pending"), request("b", "resolved"), request("c", "pending")],
      turnItems: [approval("a"), approval("b"), question("c")],
    });
    expect(pending.map((entry) => [entry.kind, entry.requestId])).toEqual([
      ["approval", "a"],
      ["question", "c"],
    ]);
  });

  it("waits for a pending request's item before offering it", () => {
    expect(
      guestPendingRequests({ runtimeRequests: [request("a", "pending")], turnItems: [] }),
    ).toEqual([]);
  });
});

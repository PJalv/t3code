import {
  GUEST_RESPOND_ROUTE,
  GUEST_SHARE_PARAM,
  GUEST_STOP_ROUTE,
  type GuestRespondRequest,
  type GuestStopRequest,
  type OrchestrationV2ThreadProjection,
  type OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  type PendingUserInputDraftAnswer,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import { resolveActiveThreadRun } from "@t3tools/client-runtime/state/thread-workflows";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { msg, T, useGT, useMessages } from "gt-react";
import { SquareIcon } from "lucide-react";
import { useState } from "react";

import { m } from "~/i18n/messages";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ComposerControl, ComposerControlIcon } from "../chat/ComposerControl";
import { type GuestPendingRequest, guestPendingRequests } from "./guestControls.logic";

const decodeErrorBody = Schema.decodeUnknownOption(Schema.Struct({ message: Schema.String }));

/** Resolves to null on success, or to a message the guest can read. */
async function postControl(
  route: typeof GUEST_STOP_ROUTE | typeof GUEST_RESPOND_ROUTE,
  body: GuestStopRequest | GuestRespondRequest,
): Promise<string | null> {
  try {
    const response = await fetch(
      `${route}?${GUEST_SHARE_PARAM}=${encodeURIComponent(body.shareId)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (response.ok) return null;
    const json: unknown = await response.json().catch(() => null);
    return Option.match(decodeErrorBody(json), {
      onNone: () => m(msg("Something went wrong. Try again.")),
      onSome: ({ message }) => message,
    });
  } catch {
    return m(msg("Could not reach the server."));
  }
}

/** Stops the agent's active run, for a full-trust guest. Shown only while a run is active. */
export function GuestStopButton({
  shareId,
  projection,
  onError,
}: {
  readonly shareId: GuestStopRequest["shareId"];
  readonly projection: Pick<OrchestrationV2ThreadProjection, "runs">;
  readonly onError: (message: string | null) => void;
}) {
  const gt = useGT();
  const [stopping, setStopping] = useState(false);
  if (resolveActiveThreadRun(projection) === null) return null;
  return (
    <ComposerControl
      aria-label={gt("Stop the agent")}
      disabled={stopping}
      onClick={async () => {
        setStopping(true);
        onError(await postControl(GUEST_STOP_ROUTE, { shareId }));
        setStopping(false);
      }}
    >
      <ComposerControlIcon icon={SquareIcon} />
    </ComposerControl>
  );
}

/** The agent's pending approvals and questions, which a full-trust guest can answer. */
export function GuestPendingRequests({
  shareId,
  projection,
}: {
  readonly shareId: GuestRespondRequest["shareId"];
  readonly projection: Pick<OrchestrationV2ThreadProjection, "runtimeRequests" | "turnItems">;
}) {
  const gt = useGT();
  const requests = guestPendingRequests(projection);
  if (requests.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2" aria-label={gt("The agent is waiting for an answer")}>
      {requests.map((request) => (
        <li
          key={request.requestId}
          className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3 text-sm"
        >
          {request.kind === "approval" ? (
            <ApprovalRequest shareId={shareId} request={request} />
          ) : (
            <QuestionRequest shareId={shareId} request={request} />
          )}
        </li>
      ))}
    </ul>
  );
}

function useRespond(shareId: GuestRespondRequest["shareId"]) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const respond = async (body: Omit<GuestRespondRequest, "shareId">) => {
    setBusy(true);
    const failure = await postControl(GUEST_RESPOND_ROUTE, { shareId, ...body });
    setBusy(false);
    setError(failure);
  };
  return { busy, error, respond };
}

function ApprovalRequest({
  shareId,
  request,
}: {
  readonly shareId: GuestRespondRequest["shareId"];
  readonly request: Extract<GuestPendingRequest, { readonly kind: "approval" }>;
}) {
  const { busy, error, respond } = useRespond(shareId);
  const detail = request.item.prompt ?? request.item.reason ?? request.item.title;
  return (
    <>
      <p className="font-medium">
        <T>The agent asks for approval</T>
      </p>
      {detail ? (
        <p className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {detail}
        </p>
      ) : null}
      {error !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end gap-1">
        <Button
          size="xs"
          variant="ghost-muted"
          disabled={busy}
          onClick={() => void respond({ requestId: request.requestId, decision: "decline" })}
        >
          <T>Decline</T>
        </Button>
        <Button
          size="xs"
          disabled={busy}
          onClick={() => void respond({ requestId: request.requestId, decision: "accept" })}
        >
          <T>Allow</T>
        </Button>
      </div>
    </>
  );
}

function QuestionRequest({
  shareId,
  request,
}: {
  readonly shareId: GuestRespondRequest["shareId"];
  readonly request: Extract<GuestPendingRequest, { readonly kind: "question" }>;
}) {
  const gt = useGT();
  const { busy, error, respond } = useRespond(shareId);
  const [drafts, setDrafts] = useState<Record<string, PendingUserInputDraftAnswer>>({});
  const questions = request.item.questions;
  const answers = buildPendingUserInputAnswers(questions, drafts);
  const update = (question: OrchestrationV2UserInputQuestion, draft: PendingUserInputDraftAnswer) =>
    setDrafts((current) => ({ ...current, [question.id]: draft }));
  return (
    <>
      {questions.map((question) => {
        const draft = drafts[question.id];
        return (
          <fieldset key={question.id} className="flex flex-col gap-1.5">
            <legend className="font-medium">{question.header}</legend>
            <p className="text-muted-foreground">{question.question}</p>
            {question.options.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {question.options.map((option) => {
                  const value = option.value ?? option.label;
                  const selected = isPendingUserInputOptionSelected(question, draft, value);
                  return (
                    <Button
                      key={value}
                      size="xs"
                      variant={selected ? "default" : "outline"}
                      aria-pressed={selected}
                      title={option.description}
                      disabled={busy}
                      onClick={() =>
                        update(
                          question,
                          togglePendingUserInputOptionSelection(question, draft, value),
                        )
                      }
                    >
                      {option.label}
                    </Button>
                  );
                })}
              </div>
            ) : null}
            {question.allowCustomAnswer !== false ? (
              <Input
                size="sm"
                aria-label={gt("Your answer to {question}", { question: question.header })}
                placeholder={gt("Your answer")}
                value={draft?.customAnswer ?? ""}
                disabled={busy}
                onChange={(event) =>
                  update(
                    question,
                    setPendingUserInputCustomAnswer(question, draft, event.target.value),
                  )
                }
              />
            ) : null}
          </fieldset>
        );
      })}
      {error !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          size="xs"
          disabled={busy || answers === null}
          onClick={() => {
            if (answers !== null) void respond({ requestId: request.requestId, answers });
          }}
        >
          <T context="verb, sends answers to the agent's questions">Answer</T>
        </Button>
      </div>
    </>
  );
}

/** The composer's hint under the message box, by what the link lets the guest do. */
export function useGuestComposerHint(trust: "approve" | "full"): string {
  const resolve = useMessages();
  return trust === "full"
    ? resolve(msg("Messages go straight to the agent"))
    : resolve(msg("The owner approves each message"));
}

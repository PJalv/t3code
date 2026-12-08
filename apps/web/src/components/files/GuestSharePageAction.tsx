import {
  AuthOrchestrationOperateScope,
  guestSharePagePath,
  guestSharePages,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { UsersIcon } from "lucide-react";
import { useState } from "react";

import { useDeadlinePassed } from "~/hooks/useDeadline";
import { useQuietThreadProjection } from "~/state/entities";
import { useEnvironmentScope } from "~/state/session";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { FileSurfaceAction } from "./fileSurfaceChrome";

/**
 * Lets the thread's guests open this workspace page, after the owner confirms, or stops it.
 * Shown only while the thread has a live guest link.
 */
export function GuestSharePageAction({
  threadRef,
  relativePath,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly relativePath: string;
}) {
  const gt = useGT();
  const share = useQuietThreadProjection(threadRef)?.projection.thread.guestShare ?? null;
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const expired = useDeadlinePassed(share === null ? null : Date.parse(share.expiresAt));
  const setGuestSharePage = useOrchestrationCommand(threadEnvironment.setGuestSharePage, {
    label: "share page with guests",
  });
  const [confirming, setConfirming] = useState(false);
  const path = guestSharePagePath(relativePath);
  if (share === null || expired || path === null || !canOperate) return null;
  const shared = guestSharePages(share).some((page) => page.path === path);
  const setShared = (next: boolean) =>
    void setGuestSharePage({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId, path, shared: next },
    });
  return (
    <>
      <FileSurfaceAction
        label={shared ? gt`Stop showing this page to guests` : gt`Show this page to guests`}
        pressed={shared}
        onPress={() => (shared ? setShared(false) : setConfirming(true))}
      >
        <UsersIcon className="size-3.5" />
      </FileSurfaceAction>
      <AlertDialog open={confirming} onOpenChange={(open) => !open && setConfirming(false)}>
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              <T>Show this page to guests?</T>
            </AlertDialogTitle>
            <AlertDialogDescription>
              <T>
                Everyone on the guest link can open{" "}
                <code className="font-medium">
                  <Var>{path}</Var>
                </code>{" "}
                and the styles, scripts, and images it loads, until the link ends. They see your
                edits as you save them.
              </T>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              <T>Cancel</T>
            </AlertDialogClose>
            <Button
              onClick={() => {
                setConfirming(false);
                setShared(true);
              }}
            >
              <T>Show page</T>
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </>
  );
}

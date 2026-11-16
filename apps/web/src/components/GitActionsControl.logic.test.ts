import { SourceControlProviderKind, type VcsStatusResult } from "@t3tools/contracts";
import { resolveAutoFeatureBranchName } from "@t3tools/shared/git";
import { assert, describe, it } from "vite-plus/test";
import {
  buildMenuItems,
  isGerritUploadAvailable,
  requiresDefaultBranchConfirmation,
  resolveChangesTotals,
  resolveLiveThreadBranchUpdate,
  resolveQuickAction,
  getMenuActionDisabledReason,
} from "./GitActionsControl.logic";

function status(overrides: Partial<VcsStatusResult> = {}): VcsStatusResult {
  return {
    isRepo: true,
    hasPrimaryRemote: true,
    isDefaultRef: false,
    refName: "feature/test",
    hasWorkingTreeChanges: false,
    workingTree: {
      files: [],
      insertions: 0,
      deletions: 0,
    },
    hasUpstream: true,
    aheadCount: 0,
    behindCount: 0,
    pr: null,
    ...overrides,
  };
}

function pushDisabledReason(gitStatus: VcsStatusResult): string | null {
  const item = buildMenuItems(gitStatus, false).find((menuItem) => menuItem.id === "push");
  assert.isDefined(item);
  return getMenuActionDisabledReason({ item, gitStatus, isBusy: false, hasPrimaryRemote: true });
}
describe("Gerrit repository actions", () => {
  const provider = {
    kind: SourceControlProviderKind.make("gerrit"),
    name: "Gerrit",
    baseUrl: "https://review.example/",
  };

  it("requires a Gerrit checkout and permission to offer upload", () => {
    const gerrit = status({ sourceControlProvider: provider });
    assert.isTrue(isGerritUploadAvailable(gerrit, true));
    assert.isFalse(isGerritUploadAvailable(gerrit, false));
    assert.isFalse(isGerritUploadAvailable(status(), true));
    assert.isFalse(isGerritUploadAvailable(null, true));
  });

  it("replaces PR creation with commit upload and never offers an ordinary push", () => {
    const items = buildMenuItems(
      status({ sourceControlProvider: provider, hasWorkingTreeChanges: true, aheadCount: 3 }),
      false,
    );
    assert.deepEqual(
      items.map((item) => item.id),
      ["commit", "deliver"],
    );
    const deliver = items.find((item) => item.id === "deliver");
    assert.deepInclude(deliver, {
      label: "Upload commit for review",
      icon: "upload",
      kind: "open_dialog",
      dialogAction: "gerrit_delivery",
      disabled: false,
    });
    assert.notInclude(
      items.map((item) => item.id),
      "push",
    );
    assert.notInclude(
      items.map((item) => item.id),
      "pr",
    );
  });

  it("routes a dirty Gerrit checkout to the delivery dialog, not a commit", () => {
    assert.deepEqual(
      resolveQuickAction(
        status({ hasWorkingTreeChanges: true, sourceControlProvider: provider }),
        false,
      ),
      {
        label: "Upload commit for review",
        disabled: false,
        kind: "open_gerrit_delivery",
      },
    );
  });

  it.each([true, false])(
    "opens delivery for a clean Gerrit checkout with upstream=%s",
    (hasUpstream) => {
      const quick = resolveQuickAction(
        status({ aheadCount: 2, hasUpstream, sourceControlProvider: provider }),
        false,
      );
      assert.deepInclude(quick, { kind: "open_gerrit_delivery", disabled: false });
      assert.equal(quick.label, "Upload commit for review");
    },
  );

  it("keeps GitHub delivery on GitHub even when a Gerrit review is attached", () => {
    const github = { ...provider, kind: SourceControlProviderKind.make("github"), name: "GitHub" };
    const quick = resolveQuickAction(
      status({
        hasWorkingTreeChanges: true,
        sourceControlProvider: github,
        pr: {
          number: 9,
          title: "Open PR",
          url: "https://example.com/pr/9",
          baseRef: "main",
          headRef: "feature/test",
          state: "open",
        },
      }),
      false,
    );
    assert.deepInclude(quick, { kind: "run_action", action: "commit_push" });
    assert.notEqual(quick.kind, "open_gerrit_delivery");
  });

  it("offers Gerrit delivery in the menu when the worktree is clean", () => {
    const quick = resolveQuickAction(
      status({ sourceControlProvider: provider, aheadOfDefaultCount: 3 }),
      false,
    );
    assert.deepInclude(quick, { kind: "open_gerrit_delivery", disabled: false });
    const items = buildMenuItems(status({ sourceControlProvider: provider }), false);
    assert.deepInclude(
      items.find((item) => item.id === "deliver"),
      { disabled: false },
    );
  });

  it("routes a dirty GitHub checkout to its own PR flow when no review is attached", () => {
    const github = { ...provider, kind: SourceControlProviderKind.make("github"), name: "GitHub" };
    assert.deepInclude(
      resolveQuickAction(
        status({ hasWorkingTreeChanges: true, sourceControlProvider: github }),
        false,
      ),
      { kind: "run_action", action: "commit_push_pr" },
    );
  });
});

describe("when: ref is clean, ahead, and has an open PR", () => {
  it("resolveQuickAction prefers push", () => {
    const quick = resolveQuickAction(
      status({
        aheadCount: 3,
        pr: {
          number: 13,
          title: "Open PR",
          url: "https://example.com/pr/13",
          baseRef: "main",
          headRef: "feature/test",
          state: "open",
        },
      }),
      false,
    );
    assert.deepInclude(quick, { kind: "run_action", action: "push", label: "Push" });
  });
});

describe("when: ref is clean, up to date, and has no open PR", () => {
  it("enables create PR when synced with upstream but ahead of default, even with local changes", () => {
    const syncedFeature = status({
      aheadCount: 0,
      behindCount: 0,
      aheadOfDefaultCount: 1,
      pr: null,
    });

    const quick = resolveQuickAction(syncedFeature, false);
    assert.deepInclude(quick, {
      label: "Create PR",
      disabled: false,
      kind: "run_action",
      action: "create_pr",
    });

    const items = buildMenuItems(syncedFeature, false);
    assert.equal(items.find((item) => item.id === "pr")?.disabled, false);

    const dirtyFeature = { ...syncedFeature, hasWorkingTreeChanges: true };
    assert.equal(
      buildMenuItems(dirtyFeature, false).find((item) => item.id === "pr")?.disabled,
      false,
    );
    assert.equal(pushDisabledReason(dirtyFeature), "No local commits to push.");
  });
});

describe("when: on default ref without open PR", () => {
  it("resolveQuickAction returns commit and push when local changes exist", () => {
    const quick = resolveQuickAction(
      status({ refName: "main", hasWorkingTreeChanges: true }),
      false,
      true,
    );
    assert.deepInclude(quick, {
      kind: "run_action",
      action: "commit_push",
      label: "Commit & push",
      disabled: false,
    });
  });
});

describe("when: local changes are behind upstream", () => {
  it("keeps the commit action available without pushing, with or without an open PR", () => {
    const behind = status({ hasWorkingTreeChanges: true, behindCount: 2 });
    const commit = {
      label: "Commit",
      disabled: false,
      kind: "run_action",
      action: "commit",
    } as const;
    assert.deepEqual(resolveQuickAction(behind, false), commit);
    assert.equal(
      pushDisabledReason({ ...behind, aheadCount: 1 }),
      "Branch is behind upstream. Pull/rebase before pushing.",
    );
    assert.deepEqual(
      resolveQuickAction(
        {
          ...behind,
          pr: {
            number: 13,
            title: "Open PR",
            url: "https://example.com/pr/13",
            baseRef: "main",
            headRef: "feature/test",
            state: "open",
          },
        },
        false,
      ),
      commit,
    );
  });
});

describe("when: ref has no upstream configured", () => {
  it("resolveQuickAction runs push and create PR when no upstream and commits are ahead", () => {
    const quick = resolveQuickAction(
      status({
        hasUpstream: false,
        aheadCount: 2,
        pr: null,
      }),
      false,
    );
    assert.deepInclude(quick, {
      kind: "run_action",
      action: "create_pr",
      label: "Push & create PR",
      disabled: false,
    });
  });

  it("resolveQuickAction publishes when no origin remote exists", () => {
    const quick = resolveQuickAction(
      status({
        hasUpstream: false,
        aheadCount: 2,
        pr: null,
      }),
      false,
      false,
      false,
    );
    assert.deepEqual(quick, {
      kind: "open_publish",
      label: "Publish repository",
      disabled: false,
    });
  });
});

describe("requiresDefaultBranchConfirmation", () => {
  it("requires confirmation for push actions on default ref", () => {
    assert.isFalse(requiresDefaultBranchConfirmation("commit", true));
    assert.isTrue(requiresDefaultBranchConfirmation("push", true));
    assert.isTrue(requiresDefaultBranchConfirmation("create_pr", true));
    assert.isTrue(requiresDefaultBranchConfirmation("commit_push", true));
    assert.isTrue(requiresDefaultBranchConfirmation("commit_push_pr", true));
    assert.isFalse(requiresDefaultBranchConfirmation("commit_push", false));
    assert.isFalse(requiresDefaultBranchConfirmation("push", false));
  });
});

describe("resolveLiveThreadBranchUpdate", () => {
  it("returns a branch update when live git status differs from stored thread metadata", () => {
    const update = resolveLiveThreadBranchUpdate({
      threadBranch: "feature/old-ref",
      gitStatus: status({ refName: "effect-atom" }),
    });

    assert.deepEqual(update, {
      branch: "effect-atom",
    });
  });
});

describe("resolveAutoFeatureBranchName", () => {
  it("increments suffix when the preferred ref name already exists", () => {
    const ref = resolveAutoFeatureBranchName(
      ["main", "feature/fix-toast-copy", "feature/fix-toast-copy-2"],
      "fix toast copy",
    );
    assert.equal(ref, "feature/fix-toast-copy-3");
  });
});

describe("resolveChangesTotals", () => {
  it("omits the file breakdown when workingTree.files are omitted and no branch preview is cached", () => {
    assert.deepEqual(
      resolveChangesTotals(
        status({
          workingTree: {
            files: [],
            filesOmitted: true,
            fileCount: 3,
            insertions: 7,
            deletions: 2,
          },
        }),
      ),
      { insertions: 7, deletions: 2, baseRef: null, breakdown: null },
    );
  });
});

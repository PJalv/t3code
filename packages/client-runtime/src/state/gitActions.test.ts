import { SourceControlProviderKind, type VcsStatusResult } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { buildMenuItems, resolveQuickAction } from "./gitActions.ts";

function status(overrides: Partial<VcsStatusResult> = {}): VcsStatusResult {
  return {
    isRepo: true,
    hasPrimaryRemote: true,
    isDefaultRef: false,
    refName: "feature/test",
    hasWorkingTreeChanges: false,
    workingTree: { files: [], insertions: 0, deletions: 0 },
    hasUpstream: true,
    aheadCount: 0,
    behindCount: 0,
    pr: null,
    ...overrides,
  };
}

describe("git action copy", () => {
  it("offers creating a PR after the feature branch has been fully pushed", () => {
    const pushed = status({ aheadCount: 0, behindCount: 0, aheadOfDefaultCount: 1 });
    expect(resolveQuickAction(pushed, false)).toMatchObject({
      disabled: false,
      kind: "run_action",
      action: "create_pr",
    });
    expect(resolveQuickAction({ ...pushed, isDefaultRef: true }, false, true).disabled).toBe(true);
  });

  it.each([
    { tracking: "with an upstream", hasUpstream: true },
    { tracking: "without an upstream", hasUpstream: false },
  ])("pushes existing commits from a clean default branch $tracking", ({ hasUpstream }) => {
    const cleanDefaultBranch = status({
      refName: "main",
      isDefaultRef: true,
      hasUpstream,
      aheadCount: 1,
    });
    expect(resolveQuickAction(cleanDefaultBranch, false, true)).toMatchObject({
      disabled: false,
      kind: "run_action",
      action: "push",
    });
  });
});

describe("Gerrit checkout actions", () => {
  const gerritStatus = (overrides: Partial<VcsStatusResult> = {}) =>
    status({
      aheadCount: 2,
      sourceControlProvider: {
        kind: SourceControlProviderKind.make("gerrit"),
        name: "Gerrit",
        baseUrl: "https://review.example/",
      },
      ...overrides,
    });
  it("offers a local commit but no ordinary push or PR", () => {
    expect(
      buildMenuItems(gerritStatus({ hasWorkingTreeChanges: true }), false).map((item) => item.id),
    ).toEqual(["commit"]);
    expect(resolveQuickAction(gerritStatus({ hasWorkingTreeChanges: true }), false)).toMatchObject({
      kind: "run_action",
      action: "commit",
    });
    expect(resolveQuickAction(gerritStatus(), false)).toMatchObject({
      kind: "show_hint",
      disabled: true,
    });
  });

  it("keeps GitHub checkout behavior independent of any linked review", () => {
    const github = gerritStatus({
      hasWorkingTreeChanges: true,
      sourceControlProvider: {
        kind: SourceControlProviderKind.make("github"),
        name: "GitHub",
        baseUrl: "https://github.com/",
      },
    });
    expect(resolveQuickAction(github, false)).toMatchObject({
      kind: "run_action",
      action: "commit_push_pr",
    });
  });
});

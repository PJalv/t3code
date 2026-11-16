import { GerritInstallationId, GerritProjectName } from "@t3tools/contracts";
import { it, expect } from "vite-plus/test";

import { gerritCloneDestination } from "./AddProjectScreen.logic";

it.each(["http", "ssh"] as const)(
  "preserves the selected installation for %s Gerrit selection",
  (transport) => {
    const match = {
      installation: GerritInstallationId.make("https://review.example/"),
      project: GerritProjectName.make("team/project"),
      httpUrl: "https://review.example/team/project",
      sshUrl: "ssh://review.example/team/project",
      ...(transport === "ssh" ? { preferredTransport: "ssh" as const } : {}),
    };
    expect(gerritCloneDestination(match)).toMatchObject({
      remoteUrl: transport === "ssh" ? match.sshUrl : match.httpUrl,
      gerritInstallation: match.installation,
      gerritProject: match.project,
    });
  },
);

import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { m } from "../../i18n/messages";
import { gerritRequirementStatus } from "./PullRequestGerritSummary";

it("uses the loaded locale for Gerrit requirement status and restores English", async () => {
  {
    await using _screen = await render(<p />, { locale: "de", router: false });
    expect(gerritRequirementStatus("satisfied", m)).toBe("Erfüllt");
    expect(gerritRequirementStatus("unsatisfied", m)).toBe("Nicht erfüllt");
    expect(gerritRequirementStatus(null, m)).toBe("Nicht verfügbar");
  }
  expect(gerritRequirementStatus("satisfied", m)).toBe("Satisfied");
});

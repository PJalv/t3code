import { describe, expect, it } from "vite-plus/test";

import { workspacePathOfPickedPage, workspaceTabStep } from "./workspacePreviewTab";

const HOUR = 60 * 60_000;
const OLD = "/api/assets/old.sig/";
const NEW = "/api/assets/new.sig/";
const minted = (revision: string, expiresAt = HOUR) => ({
  url: `http://127.0.0.1:3773${NEW}index.html`,
  revision,
  expiresAt,
});

describe("workspaceTabStep", () => {
  const currentUrl = `http://tab.local${OLD}sub/about.html?q=1#top`;
  const reload = `http://tab.local${NEW}sub/about.html?q=1#top`;

  it.each([
    {
      name: "reloads the shown page under the new grant when the file changed",
      known: { grant: OLD, revision: "r1", renewAt: HOUR },
      minted: minted("r2"),
      now: 0,
      expected: { kind: "load", url: reload },
    },
    {
      name: "keeps an unchanged page until its grant is ending",
      known: { grant: OLD, revision: "r1", renewAt: HOUR - 120_000 },
      minted: minted("r1"),
      now: 0,
      expected: { kind: "wait" },
    },
    {
      name: "moves an unchanged page to a fresh grant once its own is ending",
      known: { grant: OLD, revision: "r1", renewAt: 1_000 },
      minted: minted("r1", 2 * HOUR),
      now: 1_000,
      expected: { kind: "load", url: reload },
    },
    {
      name: "reloads a page under a grant this client did not load",
      known: undefined,
      minted: minted("r1"),
      now: 0,
      expected: { kind: "load", url: reload },
    },
  ])("$name", ({ known, minted, now, expected }) => {
    expect(workspaceTabStep({ currentUrl, known, minted, now })).toMatchObject(expected);
  });

  it("mints again when the ending grant is still the latest", () => {
    const known = { grant: NEW, revision: "r1", renewAt: 1_000 };
    const url = `http://tab.local${NEW}index.html`;
    expect(workspaceTabStep({ currentUrl: url, known, minted: minted("r1"), now: 1_000 })).toEqual({
      kind: "renew",
    });
  });

  it("leaves a tab that navigated to another site alone", () => {
    expect(
      workspaceTabStep({
        currentUrl: "https://example.com/",
        known: undefined,
        minted: minted("r2"),
        now: 0,
      }),
    ).toBeNull();
  });
});

describe("workspacePathOfPickedPage", () => {
  it("resolves a picked page below the opened file's folder", () => {
    expect(
      workspacePathOfPickedPage(
        "http://127.0.0.1:3773/api/assets/sub/a%20b.html#x",
        "site/index.html",
      ),
    ).toBe("site/sub/a b.html");
    expect(
      workspacePathOfPickedPage("http://127.0.0.1:3773/api/assets/index.html", "index.html"),
    ).toBe("index.html");
    expect(workspacePathOfPickedPage("https://example.com/index.html", "index.html")).toBeNull();
  });
});

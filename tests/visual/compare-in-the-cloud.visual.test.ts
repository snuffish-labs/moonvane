import type { BridgeData } from "../../src/renderer/example/bridge.js";
import {
  CSV_BRIEF,
  CSV_COMMITS,
  CSV_DIFFS,
  CSV_FILES,
  cloudEndedRows,
  cloudFolder,
  cloudRows,
  csvDone,
  csvHome,
  csvMoved,
  csvOnAzure,
  csvOpen,
  csvOpensPull,
  csvPullOnAzure,
  csvPushedSince,
  homeAnswers,
  homeApart,
  homeWorking,
} from "../../src/renderer/example/cloud-csv-data.js";
import {
  cloudAsks,
  cloudAsksAtLength,
  cloudRow,
  csvPushed,
  linterDone,
} from "../../src/renderer/example/cloud-data.js";
import { beforeCoordinator, clockAt } from "../../src/renderer/example/coordinator-data.js";
import { type Board, builtWindow, writesBesideBoards } from "./compare-boards.js";

/** Sessions in the cloud beside their boards, part of `npm run compare`. */
builtWindow(4471);

/** The session here once Claude read the branch and said where the work stands (board CL-told). */
const csvTold: BridgeData = {
  ...csvHome,
  said: {
    ...csvHome.said,
    "2": [
      {
        ...(csvHome.said?.["2"]?.[0] as object),
        threadId: "2",
        messages: [
          {
            ...{ id: "u1", role: "user" as const },
            parts: [{ type: "text", content: CSV_BRIEF }],
            metadata: { mvTurn: { startedAt: clockAt(9, 40), endedAt: clockAt(9, 41), end: "done" } },
          },
          {
            ...{ id: "a1", role: "assistant" as const },
            parts: [
              {
                type: "text",
                content:
                  "The CSV export works, and nothing is left of the task.\n\nThe report list has an Export as CSV button that follows the PDF export. Names with commas and quotes are escaped, and four tests cover it. Dates are still written as ISO dates, where the PDF export writes 24 Dec 2026.",
              },
            ],
          },
        ],
      },
    ],
  },
};

const BOARDS: Board[] = [
  {
    board: "CL-new",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.keyboard.press("Meta+o");
      await p.getByRole("menuitemcheckbox", { name: /^shop-web/ }).click();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Add a CSV export to the report list.");
      await p.getByRole("button", { name: /^Where it runs/ }).click();
      await p.getByRole("menuitem", { name: /^Run in cloud/ }).waitFor();
      await p.keyboard.press("4");
      await p.getByRole("button", { name: /^Open on claude\.ai/ }).waitFor();
      await p.getByText(/^Opens claude\.ai with this task filled in/).waitFor();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: /^Continue / }).waitFor();
    },
    data: {
      ...beforeCoordinator,
      folder: {
        ...cloudFolder,
        cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 2 } },
      },
    },
  },
  {
    board: "CL-azure",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.keyboard.press("Meta+o");
      await p.getByRole("menuitemcheckbox", { name: /^shop-web/ }).click();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Add a CSV export to the report list.");
      await p.getByRole("button", { name: /^Where it runs/ }).click();
      await p.getByRole("menuitem", { name: /^Run in cloud/ }).waitFor();
      await p.keyboard.press("4");
      await p.getByRole("button", { name: /^Open on claude\.ai/ }).waitFor();
      await p.getByText(/^Opens claude\.ai with this task filled in/).waitFor();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: /^Continue / }).waitFor();
    },
    data: {
      ...beforeCoordinator,
      folder: {
        ...cloudFolder,
        cloud: { repository: "dev.azure.com/contoso/shop/shop-web", from: { branch: "main", ahead: 2 } },
      },
    },
  },
  {
    board: "CL-cant",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Fix the login redirect loop.");
      await p.getByRole("button", { name: /^Continue / }).waitFor();
      await p.getByRole("button", { name: /^Where it runs/ }).click();
      await p.getByRole("menuitem", { name: /^Run in cloud/, disabled: true }).waitFor();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: /^Continue / }).waitFor();
    },
    data: {
      ...beforeCoordinator,
      folder: {
        ...cloudFolder,
        cloud: {
          refused: "A cloud session clones from GitHub or Azure DevOps, and its origin is gitlab.com/acme/shop-api.",
        },
      },
    },
  },
  {
    board: "CL-rows",
    keys: [],
    open: async (p) => {
      // Not ⌘1: the session that asks you stands first.
      await p.getByRole("button", { name: /^CSV export for reports/ }).click();
      await p.getByRole("heading", { name: "Nothing on GitHub yet." }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: cloudRows,
  },
  {
    board: "CL-open",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Export the report list as CSV" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvOpen,
  },
  {
    board: "CL-done",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "The report list has a CSV export, with tests." }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvDone,
  },
  {
    board: "CL-ended",
    keys: ["Meta+3"],
    open: async (p) => {
      await p.getByRole("heading", { name: "ESLint 10 is in, and lint passes." }).waitFor();
      await p.getByRole("heading", { name: "Pushed 4 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: cloudEndedRows,
  },
  {
    board: "CL-azure-done",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "The report list has a CSV export, with tests." }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvOnAzure,
  },
  {
    board: "CL-azure-open",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.getByRole("button", { name: "Open a pull request…" }).click();
      await p.getByText("Claude’s draft, from the 3 commits").waitFor();
      await p.locator(".kd-prose").waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvOpensPull,
  },
  {
    board: "CL-azure-pull",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Open pull request 482" }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvPullOnAzure,
  },
  {
    board: "CL-home",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Show the local session" }).waitFor();
      await p.getByRole("heading", { name: "Pushed 3 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvHome,
  },
  {
    board: "CL-told",
    keys: ["Meta+2"],
    open: async (p) => {
      await p.getByRole("button", { name: "What else this session was told" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvTold,
  },
  {
    board: "CL-home-working",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Bring home" }).click();
      await p.getByRole("group", { name: "Bring home" }).waitFor();
      await p.getByRole("heading", { name: /^Pushed/ }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: homeWorking,
  },
  {
    board: "CL-home-asks",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Bring home" }).click();
      await p.getByRole("group", { name: "Bring home" }).waitFor();
      await p.getByRole("heading", { name: /^Pushed/ }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: homeAnswers,
  },
  {
    board: "CL-home-apart",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Bring home" }).click();
      await p.getByRole("group", { name: "Bring home" }).waitFor();
      await p.getByRole("heading", { name: /^Pushed/ }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: homeApart,
  },
  {
    board: "CL-since",
    keys: ["Meta+2"],
    open: async (p) => {
      await p.getByRole("button", { name: "Get them" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvPushedSince,
  },
  {
    board: "CL-since-open",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Get 2 commits" }).waitFor();
      await p.getByRole("heading", { name: "Pushed 5 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvPushedSince,
  },
  {
    board: "CL-moved",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Find the folder…" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvMoved,
  },
  {
    board: "CL-words",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("table").waitFor();
      await p.mouse.move(0, 0);
    },
    data: cloudAsksAtLength,
  },
  {
    board: "CL-remove",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: /^Pushed/ }).waitFor();
      await p.keyboard.press("Meta+Backspace");
      await p.getByRole("group", { name: "Remove the row" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: csvOpen,
  },
  {
    board: "CL-review",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: /^Review/ }).click();
      await p.getByRole("heading", { name: "Review" }).waitFor();
      // The colours come from a worker, after the lines.
      await p.getByRole("article", { name: "export.ts" }).locator(".kd-code").first().waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...csvDone, diffs: CSV_DIFFS },
  },
  {
    board: "CL-no-gh",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "MoonVane can’t read the pull request." }).waitFor();
      await p.getByRole("heading", { name: "Pushed 2 commits" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: {
      ...beforeCoordinator,
      cloud: [
        cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
          ...{ pushed: csvPushed, readAt: clockAt(9, 16) },
          unread: { kind: "missing", why: "gh: command not found" },
        }),
        linterDone,
      ],
      cloudWork: { "cloud-csv": { files: CSV_FILES.slice(0, 3), commits: CSV_COMMITS.slice(0, 2) } },
    },
  },
  {
    board: "CL-asks",
    keys: ["Meta+0"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Should the export include archived reports?" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: cloudAsks,
  },
];
writesBesideBoards(BOARDS);

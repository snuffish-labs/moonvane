import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FileDiff } from "@moonvane/core";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { accountHello, accountReview } from "../../src/renderer/example/account-data.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { file, line } from "../../src/renderer/example/diff-lines.js";
import { phaseHello } from "../../src/renderer/example/plans-data.js";
import {
  boardPushes,
  boardPushRead,
  boardThreads,
  chapteredPull,
  comparedReview,
  foundPull,
  foundTwicePull,
  pullDiffs,
  reviewedPull,
  reviewSession,
  reviewSkills,
  skillAsks,
  skillMessages,
  skillSession,
  teamReview,
  walkedDiffs,
  walkedPull,
  yourFailedBuilds,
  yourFailedPull,
  yourNextSteps,
  yourNotes,
  yourPull,
  yourPushed,
  yourPushes,
  yourThreads,
} from "../../src/renderer/example/pull-review-data.js";
import { keyOf } from "../../src/renderer/pulls/next.js";
import { type Board, boards, browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { inboxOf, lastLine, now, past, pulls, sessions } from "./compare-data.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** A pull request's review, your own pull request, and a session's Review beside their boards, part of `npm run compare`. */
builtWindow(4473);

/** Opens the review of !1482 on Files, which the review boards show; another one is first in the list. */
async function startReview(page: Page) {
  await page.locator(".kd-pulls-main").getByRole("button", { name: "Checkout: retry failed card payments" }).click();
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("tab", { name: /^Files/ }).click();
}

/** The V-Review board's change: the account header's split layout, as Claude wrote it. */
const diffs: FileDiff[] = [
  file("src/settings/AccountPage.tsx", "modified", 4, 2, [
    line("context", "  return (", 41, 41),
    line("context", "    <Page>", 42, 42),
    line("del", '      <Toolbar title="Account" />', 43),
    line("add", "      <SplitHeader", undefined, 43),
    line("add", '        title="Account"', undefined, 44),
    line("add", "        actions={<SaveCancel sticky />}", undefined, 45),
    line("add", "      />", undefined, 46),
    line("context", "      <ProfileSection />", 44, 47),
    line("context", "      <SecuritySection />", 45, 48),
    line("del", "      <FormActions />", 46),
    line("context", "    </Page>", 47, 49),
  ]),
  file("src/settings/SplitHeader.tsx", "added", 38, 0),
  file("src/settings/SaveCancel.tsx", "modified", 6, 1),
  file("src/settings/index.ts", "modified", 1, 0),
  file("tests/AccountPage.test.tsx", "modified", 22, 3),
  file("tests/SplitHeader.test.tsx", "added", 41, 0),
  file("docs/CHANGELOG.md", "modified", 2, 0),
];

/** The file Claude left as it was, on the RV-answers board. */
const toolbar = [
  'import type { ReactNode } from "react";',
  'import { Heading } from "../type/Heading";',
  "",
  "// The top of a page: its own heading, and what acts on all of it.",
  "",
  "type ToolbarProps = {",
  "  title: string;",
  "  /** What stands at its end. */",
  "  actions?: ReactNode;",
  "};",
  "",
  "export function Toolbar({ title, actions }: ToolbarProps) {",
  "  return (",
  '    <header className="toolbar">',
  "      <Heading>{title}</Heading>",
  "      {actions}",
  "    </header>",
  "  );",
  "}",
];

/** The RV-session boards: that session's chat, with the review skills of its folder (plan RV6). */
const inChat = {
  ...{ past, waiting: [], inbox: { state: "signed-out" as const }, diffs, said: { "3": [accountHello(now)] } },
  reviewSkills: { ...reviewSkills, skills: reviewSkills.skills.filter((s) => s.name !== "dependency-review") },
};
const reviewed = sessions.map((s) => (s.title === "Account header" ? { ...s, reviews: [accountReview(now)] } : s));

/** The RV-answers board: what Claude answered to each comment of your review of it (plans RV4 and RV5). */
const answered: SessionInfo[] = sessions.map((s) =>
  s.title === "Account header"
    ? {
        ...s,
        comments: [
          {
            ...{ n: 1, path: "src/settings/AccountPage.tsx", line: 45, removed: false },
            text: "The buttons should stay in view on a long page.",
            answer: {
              state: "fixed",
              text: "They stick to the top now, and a new test scrolls the page to see it.",
              changed: [{ path: "src/settings/SaveCancel.tsx", line: 6 }],
            },
          },
          {
            ...{
              n: 2,
              path: "src/settings/AccountPage.tsx",
              line: 46,
              removed: false,
              before: ["      <FormActions />"],
            },
            text: "Take FormActions out of the repository too.",
            answer: {
              state: "not-fixed",
              text: "The billing page still uses it, so I left the component. It can go when that page has the new header.",
              changed: [{ path: "src/billing/BillingPage.tsx", line: 18 }],
            },
          },
          {
            ...{ n: 3, path: "src/layout/Toolbar.tsx", line: 9, removed: false, before: ["  actions?: ReactNode;"] },
            text: "Call this prop buttons.",
            answer: {
              state: "disagrees",
              text: "SplitHeader and Page both say actions, and a second word for the same thing would be harder to find.",
              changed: [{ path: "src/settings/SplitHeader.tsx", line: 12 }],
            },
          },
          {
            ...{ n: 4, path: "src/settings/SaveCancel.tsx", line: 4, removed: false },
            text: "Esc should cancel.",
            answer: { state: "fixed", text: "It does now, also from inside a field.", changed: [] },
          },
          {
            ...{ n: 5, path: "src/settings/SaveCancel.tsx", line: 6, removed: false },
            text: "Does the page scroll under them?",
            answer: { state: "answered", text: "Yes, they stand on the page's own background.", changed: [] },
          },
        ],
      }
    : s,
);

/** The same, its first hunk's head with the numbers its lines have, which the lines around a change are read by. */
const numbered = diffs.map((f, i) =>
  i > 0 ? f : { ...f, hunks: f.hunks.map((h) => ({ ...h, oldStart: 41, oldLines: 7, newStart: 41, newLines: 9 })) },
);

/** With the lines the findings are on. */
const withFindings = numbered.map((f) => {
  const at = { "src/settings/SaveCancel.tsx": 4, "tests/AccountPage.test.tsx": 12 }[f.path];
  return at ? { ...f, hunks: f.hunks.map((h) => ({ ...h, lines: [line("add", "", undefined, at)] })) } : f;
});

/** The review board: its files by chapter, and one teammate's thread. */
const reviewData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: {
    state: "synced",
    at: new Date(now - 60_000).toISOString(),
    // The walkthrough's tree shows the files by chapter, then folder (plan RX7).
    pulls: [chapteredPull, ...pulls.slice(1)],
    failures: [],
    error: null,
  },
  diffs: [],
  // The board's walkthrough ends with the Generated group (plan RX4).
  pullDiffs: [...pullDiffs, file("package-lock.json", "modified", 214, 37)],
  threads: [
    {
      id: 7,
      status: "active",
      path: "src/payments/PaymentRetryWorker.ts",
      line: 41,
      removed: false,
      iteration: null,
      comments: [
        {
          id: 1,
          author: "Jonas B.",
          text: "Nit: name it enqueueRetry so it reads as a side effect.",
          published: new Date(now - 40 * 60_000).toISOString(),
        },
      ],
    },
  ],
};

const onePane = (id: string) => ({ kind: "pane" as const, id: `p${id}`, tabs: [id], active: id });

/** The PRD-Range boards' file: !1482's webhook, with three added lines to comment on together. */
const webhookDiffs: FileDiff[] = pullDiffs.map((f) =>
  f.path === "src/webhooks/stripe.ts"
    ? {
        ...f,
        hunks: [
          {
            oldStart: 18,
            oldLines: 9,
            newStart: 18,
            newLines: 10,
            section: "",
            lines: [
              line("context", "export async function onDeclined(event: DeclinedEvent) {", 18, 18),
              line("context", "  const order = await orders.find(event.orderId)", 19, 19),
              line("context", "  if (!order) return", 20, 20),
              line("del", "  await psp.charge(order)", 21),
              line("del", "  await markPaid(order)", 22),
              line("add", '  await queue.add("retry", { orderId: order.id })', undefined, 21),
              line("add", "  await markPending(order)", undefined, 22),
              line("add", '  await audit.log("retry.queued", order.id)', undefined, 23),
              line("context", "}", 23, 24),
              line("context", "", 24, 25),
              line("context", "export const handlers = { declined: onDeclined }", 25, 26),
              line("context", "", 26, 27),
            ],
          },
        ],
      }
    : f,
);

const rangeData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: {
    state: "synced",
    at: new Date(now - 60_000).toISOString(),
    pulls: [chapteredPull, ...pulls.slice(1)],
    failures: [],
    error: null,
  },
  diffs: [],
  pullDiffs: webhookDiffs,
};

/** Opens !1482's webhook in Split, where the PRD-Range boards draw it. */
async function openWebhook(p: Page) {
  await startReview(p);
  await p.getByRole("article", { name: "src/payments/PaymentRetryWorker.ts" }).waitFor();
  await p.getByRole("button", { name: "Split" }).click();
  await p.keyboard.press("Meta+p");
  await p.keyboard.type("stripe");
  await p.keyboard.press("Enter");
  const webhook = p.getByRole("article", { name: "src/webhooks/stripe.ts" });
  await webhook.locator(".kd-review-hunk[data-split]").getByText("markPending").waitFor();
  return webhook;
}

/** The RV boards: what a review skill found in !1482 (plan RV2). */
const foundData: BridgeData = {
  ...reviewData,
  inbox: inboxOf([foundPull, ...pulls.slice(1)]),
  pullDiffs: [...webhookDiffs, file("package-lock.json", "modified", 214, 37)],
  findings: { [keyOf(foundPull)]: [teamReview] },
};

/** The RV-both board: two of them are what Claude's first read found too (plan RV10). */
const foundTwiceData: BridgeData = {
  ...foundData,
  inbox: inboxOf([foundTwicePull, ...pulls.slice(1)]),
  findings: { [keyOf(foundTwicePull)]: [comparedReview] },
};

/** The RV-reviews and RV-running boards: the Reviews panel, before a skill ran and while one does (plan RV3). */
const { id: runId } = skillSession;
const skillsData: BridgeData = {
  ...reviewData,
  inbox: inboxOf([walkedPull, ...pulls.slice(1)]),
  pullDiffs: walkedDiffs,
  threads: [],
  review: reviewSession,
  said: { [reviewSession.id]: [{ ...phaseHello, messages: [] }] },
  reviewSkills,
};
const runningData: BridgeData = {
  ...reviewData,
  sessions: [...sessions, skillSession],
  said: { [runId]: [{ ...phaseHello, messages: skillMessages, busy: true }] },
  reviewSkills,
};
const asksData: BridgeData = {
  ...runningData,
  waiting: [{ sessionId: runId, card: skillAsks, since: now - 60_000 }],
  said: { [runId]: [{ ...phaseHello, messages: skillMessages, busy: true, cards: [skillAsks] }] },
};

const authorData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: inboxOf([yourPull]),
  diffs: [],
  own: {
    id: "own",
    cwd: "/Users/me/pull-clones/contoso/r-web-shop-fix-1507",
    state: "running",
    startedAt: now,
    own: yourPull,
  },
  threads: yourThreads,
  suggestions: yourNextSteps,
};

/** The findings in the files' place, with the first one's card open. */
const openFound: Board["open"] = async (p) => {
  await startReview(p);
  await p.getByRole("button", { name: "Findings 6" }).click();
  await p
    .getByRole("button", { name: /The card can be charged twice/ })
    .first()
    .click();
  await p.getByText("What happens").first().waitFor();
};

const BOARDS: Board[] = [
  {
    board: "V-PR",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      // The rail repeats the thread's text in its card; below 960px there is no rail and the thread waits in a sheet.
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
    },
    data: reviewData,
  },
  {
    board: "RV-list",
    keys: ["Meta+Shift+p"],
    open: openFound,
    data: foundData,
  },
  {
    board: "RV-both",
    keys: ["Meta+Shift+p"],
    open: openFound,
    data: foundTwiceData,
  },
  {
    board: "RV-report",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: "Findings · 6" }).click();
      await p.getByRole("heading", { name: "The card can be charged twice" }).waitFor();
      await p.locator(".kd-finding-file .kd-code").first().waitFor();
    },
    data: foundData,
  },
  {
    board: "RV-reviews",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: "Overview" }).click();
      await p.locator(".kd-tour-code .kd-code").first().waitFor();
      await p.keyboard.press("Shift+r");
      await p.getByRole("button", { name: "Start, team-review" }).waitFor();
    },
    data: skillsData,
  },
  {
    board: "RV-running",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
      await p.keyboard.press("Shift+r");
      await p.getByRole("button", { name: "Follow, team-review" }).click();
      await p.getByText("Two findings so far.").waitFor();
    },
    data: runningData,
  },
  {
    board: "RV-asks",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
      await p.keyboard.press("Shift+r");
      await p.getByText("team-review is waiting for you").waitFor();
    },
    data: asksData,
  },
  {
    board: "PRD-Session",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
      await p.getByText(/^Reviewing · 0 of 5 files/).waitFor();
      await p.locator(".kd-review-row .kd-code").first().waitFor();
    },
    data: { ...reviewData, review: reviewSession },
  },
  {
    board: "PRD-SessionSplit",
    keys: ["Meta+4"],
    open: async (p) => {
      await p.getByRole("tab", { name: /^Files/ }).click();
      await p.getByText("Nit: name it enqueueRetry so it reads as a side effect.").first().waitFor();
    },
    data: {
      ...reviewData,
      sessions: [...sessions, reviewSession],
      said: {
        "4": lastLine("/Users/me/Projects/kladler", "Drawing the four states first, then wiring app.dock.setIcon."),
      },
      workspaces: sessions.map(({ id }) => ({
        id: `w${id}`,
        root:
          id === "4"
            ? { kind: "split", id: "s4", dir: "row", ratio: 0.5, a: onePane("4"), b: onePane("9") }
            : onePane(id),
        focus: id === "4" ? "9" : id,
      })),
    },
  },
  {
    board: "F-GoTo",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("article", { name: "src/payments/PaymentRetryWorker.ts" }).waitFor();
      await p.keyboard.press("Meta+p");
      await p.keyboard.type("retry");
      await p
        .getByRole("option", { name: /PaymentRetryWorker/ })
        .first()
        .waitFor();
    },
    data: rangeData,
  },
  {
    board: "PRD-Range",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      const webhook = await openWebhook(p);
      const number = (n: number) => webhook.locator(`.kd-review-row[data-side="new"][data-at="${n}"]`);
      // The numbers are drawn at the line's left edge.
      const position = { x: 40, y: 10 };
      await number(21).hover({ position });
      await p.mouse.down();
      await number(23).hover({ position });
      await p.mouse.up();
      await p.keyboard.type(
        "These three belong together. Queue the retry in one place so a new event can't skip the log.",
      );
    },
    data: rangeData,
  },
  {
    board: "ME-review",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      const file = p.getByRole("article", { name: "src/payments/PaymentRetryWorker.ts" });
      await file.locator(".kd-code").first().waitFor();
      await file.locator('.kd-review-row[data-side="new"][data-at="42"]').hover({ position: { x: 40, y: 10 } });
      await p.mouse.down();
      await p.mouse.up();
      await p.locator(".kd-review-box .kd-prose").waitFor();
      const lines = ["Two things before this goes out:", "1. Read the wait from `retryPolicy`, **not here**"];
      for (const line of [...lines, "Say in the log which try it was", ""]) {
        await p.keyboard.type(line);
        await p.keyboard.press("Enter");
      }
      await p.keyboard.type("The rest reads well.");
    },
    data: reviewData,
  },
  {
    board: "PRD-Threads",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: /^Threads · / }).click();
      await p.getByText("Backoff of 1, 2, 4 minutes feels short").first().waitFor();
    },
    data: {
      review: reviewSession,
      past,
      sessions,
      waiting: [],
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: [reviewedPull, ...pulls.slice(1)],
        failures: [],
        error: null,
      },
      diffs: [],
      iterations: boardPushes,
      pullDiffs,
      pushRead: boardPushRead,
      threads: boardThreads,
    },
  },
  {
    board: "PRD-Iterations",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: /^Iterations · / }).click();
      await p.getByRole("region", { name: "Files changed" }).getByText("src/payments/retryPolicy.ts").waitFor();
    },
    data: {
      review: reviewSession,
      past,
      sessions,
      waiting: [],
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: [reviewedPull, ...pulls.slice(1)],
        failures: [],
        error: null,
      },
      diffs: [],
      pullDiffs,
      pushRead: boardPushRead,
      iterations: boardPushes,
    },
  },
  {
    board: "PRD-Overview",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await startReview(p);
      await p.getByRole("tab", { name: "Overview" }).click();
      await p.locator(".kd-tour-code .kd-code").first().waitFor();
    },
    data: {
      past,
      sessions,
      waiting: [],
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: [walkedPull, ...pulls.slice(1)],
        failures: [],
        error: null,
      },
      diffs: [],
      pullDiffs: walkedDiffs,
    },
  },
  {
    board: "V-Review",
    // Account header, the board's session, then its Review tab.
    keys: ["Meta+3", "Meta+Shift+r"],
    open: (p) => p.getByRole("article", { name: "src/settings/AccountPage.tsx" }).locator(".kd-code").first().waitFor(),
    data: { past, sessions, waiting: [], inbox: { state: "signed-out" }, diffs },
  },
  {
    board: "RV-answers",
    keys: ["Meta+3", "Meta+Shift+r"],
    open: async (p) => {
      await p.getByRole("button", { name: /^Call this prop/ }).click();
      await p.getByText("SplitHeader and Page both").waitFor();
      await p.getByRole("article", { name: "src/settings/AccountPage.tsx" }).locator(".kd-code").first().waitFor();
      await p.mouse.move(0, 0);
    },
    data: {
      ...{ past, sessions: answered, waiting: [], inbox: { state: "signed-out" }, diffs },
      unchanged: { "src/layout/Toolbar.tsx": toolbar },
    },
  },
  {
    board: "RV-session-start",
    keys: ["Meta+3"],
    open: (p) => p.getByText("Not reviewed yet.").waitFor(),
    data: { ...inChat, sessions },
  },
  {
    board: "RV-session-found",
    keys: ["Meta+3"],
    open: (p) => p.getByText("team-review found 4 things").waitFor(),
    data: { ...inChat, sessions: reviewed },
  },
  {
    board: "RV-session-review",
    keys: ["Meta+3", "Meta+Shift+r"],
    open: async (p) => {
      await p.getByRole("button", { name: /^The buttons cover the last field/ }).click();
      await p
        .getByRole("region", { name: /^Finding on line 45/ })
        .getByText("What happens")
        .waitFor();
      await p.locator(".kd-code").first().waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...inChat, sessions: reviewed, diffs: withFindings },
  },
  {
    board: "RV-session-one",
    keys: ["Meta+3"],
    open: async (p) => {
      await p.getByRole("button", { name: /^One at a time/ }).click();
      await p.getByRole("region", { name: /^Finding on line 45/ }).waitFor();
      await p.locator(".kd-code").first().waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...inChat, sessions: reviewed, diffs: withFindings },
  },
  {
    board: "V-edit",
    // The same change, its new header's lines being changed by hand (LD14).
    keys: ["Meta+3", "Meta+Shift+r"],
    open: async (p) => {
      const account = p.getByRole("article", { name: "src/settings/AccountPage.tsx" });
      await account.locator(".kd-code").first().waitFor();
      await account.locator('.kd-review-row[data-line="44"] .kd-diff-code').click();
      await p.keyboard.press("e");
      const field = p.getByRole("textbox", { name: "Lines 43 to 46 of AccountPage.tsx" });
      const text = await field.inputValue();
      const at = text.indexOf("Account");
      await field.evaluate((el: HTMLTextAreaElement, from) => el.setSelectionRange(from, from + 7), at);
      await p.keyboard.type("Your account");
      await p.keyboard.press("ArrowRight");
      expect(await field.inputValue()).toBe(text.replace("Account", "Your account"));
      await p.locator(".kd-review-edit button:enabled", { hasText: "Save" }).waitFor();
      await p.locator(".kd-review-edit .kd-code").first().waitFor();
      await p.mouse.move(0, 0);
    },
    data: { past, sessions, waiting: [], inbox: { state: "signed-out" }, diffs: numbered },
  },
  {
    board: "F-Author",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByText("Amount gets clipped at 1280px with the new column.").waitFor();
      // The cards and the reviewers stand out on the page (#1730's D10).
      const ground = (of: string) =>
        p
          .locator(of)
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await ground(".kd-yours-card")).toBe(await ground(".kd-yours-side"));
      expect(await ground(".kd-yours-card")).not.toBe(await ground(".kd-yours"));
    },
    data: { ...authorData, threads: [...yourThreads, ...yourNotes] },
  },
  {
    board: "F-Author-waiting",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByText("Amount gets clipped at 1280px with the new column.").waitFor();
      await p.getByRole("button", { name: /^Take off/ }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...authorData, inbox: inboxOf([{ ...yourPull, tags: ["Waiting for Reviewer"] }]) },
  },
  {
    board: "F-Author-session",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByText("Amount gets clipped at 1280px with the new column.").waitFor();
      await p.keyboard.press("Meta+Enter");
      await p.getByRole("button", { name: "Pull request", exact: true }).waitFor();
      await p.getByText("Amount gets clipped at 1280px with the new column.").waitFor();
      await p.mouse.move(0, 0);
    },
    data: authorData,
  },
  {
    board: "F-Author-trust",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByRole("button", { name: /^Fix in a session/ }).click();
      await p.getByRole("region", { name: "Load this folder's settings?" }).waitFor();
      await p.getByText("waits for your answer").waitFor();
      await p.mouse.move(0, 0);
    },
    data: {
      ...authorData,
      said: {
        own: [
          {
            ...phaseHello,
            context: { cwd: "/Users/me/pull-clones/contoso/r-web-shop-fix-1507", forkOf: null, sessionId: null },
            auth: "starting",
            cards: [
              {
                ...{ id: "t1", kind: "trust", repository: "web-shop" },
                cwd: "/Users/me/pull-clones/contoso/r-web-shop-fix-1507",
                settings: {
                  files: [".claude/settings.json"],
                  hooks: [{ event: "After edits", matcher: null, command: "npm run format" }],
                  ...{ mcpServers: [], unreadable: [] },
                },
              },
            ],
          },
        ],
      },
    },
  },
  {
    board: "F-Author-palette",
    keys: ["Meta+k"],
    open: async (p) => {
      await p.locator(".kd-palette-find").fill("!");
      await p.getByText("start with Claude").waitFor();
    },
    data: authorData,
  },
  {
    board: "F-Author-reply",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByText("Amount gets clipped at 1280px with the new column.").waitFor();
      await p.keyboard.press("r");
      await p
        .getByRole("textbox", { name: /^Reply in thread/ })
        .fill("Pinned Amount, and Retry shrinks to an icon now.");
      await p.getByRole("button", { name: "Ways to reply" }).click();
      await p.getByRole("menuitemradio", { name: "Reply and resolve" }).click();
      await p.getByRole("button", { name: "Ways to reply" }).click();
    },
    data: authorData,
  },
  {
    board: "F-Author-files",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByRole("tab", { name: /^Files/ }).click();
      await p
        .getByRole("article", { name: "src/payments/PaymentRetryWorker.ts" })
        .locator(".kd-code")
        .first()
        .waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...authorData, pullDiffs },
  },
  {
    board: "F-Author-checks",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByRole("tab", { name: /^Checks/ }).click();
      await p.getByRole("heading", { name: "2 checks stop the merge" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: {
      ...authorData,
      inbox: inboxOf([yourFailedPull]),
      builds: yourFailedBuilds,
    },
  },
  {
    board: "F-Author-iterations",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Work through comments" }).click();
      await p.getByRole("tab", { name: /^Iterations/ }).click();
      await p.getByRole("region", { name: "Files changed" }).getByText("src/admin/retryStatus.ts").waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...authorData, iterations: yourPushes, pullDiffs: yourPushed },
  },
];
writesBesideBoards(BOARDS);

// The Overview's board is 1440 wide; on an ultrawide screen it lays itself out in columns, which has no board render.
describe("the Overview on an ultrawide screen", () => {
  it.each(["dark", "light"] as const)(
    "opens every step in three columns (%s)",
    async (colorScheme) => {
      const overview = BOARDS.find((b) => b.board === "PRD-Overview");
      if (!overview) throw new Error("No PRD-Overview board to take the data from");
      const page = await browser.newPage({
        viewport: { width: 3440, height: 1440 },
        colorScheme,
        reducedMotion: "reduce",
      });
      await page.addInitScript(installBridge, overview.data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Control+Shift+p");
      await overview.open(page);
      const boxes = await page
        .locator(".kd-tour-part")
        .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().left));
      expect(boxes).toHaveLength(6);
      expect(new Set(boxes).size).toBe(3);
      await page.screenshot({ path: resolve(out, "build", `PRD-Overview-ultrawide-${colorScheme}.png`) });
      await page.close();
    },
    60_000,
  );
});

describe("the Overview's structure", () => {
  it.each([
    { width: 1440, beside: true, tabRows: 1 },
    { width: 900, beside: false, tabRows: 2 },
  ])(
    "shows a long title whole, and each part's name where there is room, at $width",
    async ({ width, beside, tabRows }) => {
      const overview = BOARDS.find((b) => b.board === "PRD-Overview");
      if (overview?.data.inbox?.state !== "synced") throw new Error("No PRD-Overview board to take the data from");
      const title =
        "Checkout: retry failed card payments when the bank says no for a reason that passes, and tell the customer what happens next";
      const [first, ...rest] = overview.data.inbox.pulls;
      if (!first) throw new Error("The PRD-Overview board has no pull request");
      const inbox = { ...overview.data.inbox, pulls: [{ ...first, title }, ...rest] };
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
      await page.addInitScript(installBridge, { ...overview.data, inbox });
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Control+Shift+p");
      await overview.open(page);
      const heading = page.locator(".kd-overview-title h2");
      expect(await heading.textContent()).toBe(title);
      expect(await heading.evaluate((h) => h.scrollWidth <= h.clientWidth && h.scrollHeight <= h.clientHeight)).toBe(
        true,
      );
      const parts = await page.locator(".kd-overview-part").evaluateAll((all) =>
        all.map((part) => {
          const [name, held] = [...part.children].map((c) => c.getBoundingClientRect());
          return name !== undefined && held !== undefined && held.left >= name.right;
        }),
      );
      expect(parts).toEqual(Array(9).fill(beside));
      // The way back and the tabs share a row until there is no room for both.
      const tops = await page
        .locator(".kd-pull-head")
        .evaluate((head) => ["button", "[role=tab]"].map((s) => head.querySelector(s)?.getBoundingClientRect()));
      const [back, tab] = tops;
      if (!back || !tab) throw new Error("No way back or tabs in the head");
      expect(tab.top >= back.bottom ? 2 : 1).toBe(tabRows);
      await page.close();
    },
    60_000,
  );
});

describe("a finding that the first read has too, with little room", () => {
  it("keeps its line in its row, and its card's buttons in view once the first read's words are open", async () => {
    const [charged, , fraud] = comparedReview.findings;
    const [first] = comparedReview.twice?.same ?? [];
    if (!charged || !fraud || !first || foundTwicePull.firstRead?.state !== "read") throw new Error("No RV-both data");
    const long = { ...fraud, path: "src/payments/PaymentRetryWorkerWithBackoffAndLimits.ts", line: 1240 };
    const comment = { ...first.comment, text: "Does the worker charge the card a second time? ".repeat(8).trim() };
    const { read } = foundTwicePull.firstRead;
    const pull: typeof foundTwicePull = {
      ...foundTwicePull,
      firstRead: { state: "read", read: { ...read, comments: [comment, ...read.comments.slice(1)] } },
    };
    const report = {
      ...comparedReview,
      findings: comparedReview.findings.map((f) => (f === fraud ? long : f)),
      twice: { of: "", same: [{ ...first, comment }, ...(comparedReview.twice?.same.slice(1) ?? [])] },
    };
    const page = await browser.newPage({ viewport: { width: 1440, height: 760 }, reducedMotion: "reduce" });
    await page.addInitScript(installBridge, {
      ...foundTwiceData,
      inbox: inboxOf([pull, ...pulls.slice(1)]),
      findings: { [keyOf(pull)]: [report] },
    });
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Control+Shift+p");
    await openFound(page);
    const row = page.getByRole("button", { name: /^Fraud declines are retried/ }).first();
    expect(await row.textContent()).toMatch(/:1240By both · Verified$/);
    const [place, name] = await Promise.all(
      [".kd-listed-place", ".kd-listed-place > span"].map((of) =>
        row.locator(of).evaluate((el) => ({ cut: el.scrollWidth > el.clientWidth })),
      ),
    );
    expect([place?.cut, name?.cut]).toEqual([false, true]);
    const card = page.locator('[data-suggestion][data-current="true"]');
    await card.getByRole("button", { name: "Show its words" }).click();
    const [pane, discard] = await Promise.all([
      page.locator(".kd-review-diffs").first().boundingBox(),
      page
        .locator('[data-suggestion][data-current="true"]')
        .getByRole("button", { name: /^Discard/ })
        .boundingBox(),
    ]);
    if (!pane || !discard) throw new Error("No diffs or no card");
    expect(discard.y + discard.height).toBeLessThanOrEqual(pane.y + pane.height);
    await page.screenshot({ path: resolve(out, "build", "RV-both-little-room.png") });
    await page.close();
  }, 60_000);
});

// The canvas draws the narrow review in Mocha only, as a 900×680 window at 60,40 on its 1440×900 board.
describe("the narrow review beside its board", () => {
  it("writes F-Narrow-pr beside its board", async () => {
    const review = BOARDS.find((b) => b.board === "V-PR");
    if (!review) throw new Error("No V-PR board to take the review's data from");
    const page = await browser.newPage({
      viewport: { width: 900, height: 680 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installBridge, review.data);
    await page.goto(url);
    await windowReady(page);
    for (const key of review.keys) await page.keyboard.press(key);
    await review.open(page);
    const shot = await page.screenshot({ path: resolve(out, "build", "F-Narrow-pr-mocha.png") });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.setContent(`<body style="margin:0;background:#11111b">
      <img src="data:image/png;base64,${shot.toString("base64")}" style="position:absolute;left:60px;top:40px"></body>`);
    const build = await page.screenshot();
    const render = readFileSync(resolve(boards, "F-Narrow-pr-mocha.png"));
    await sideBySide(page, "F-Narrow-pr · mocha", render, build, resolve(out, "F-Narrow-pr-mocha.png"));
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);
});

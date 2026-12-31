import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import axe from "axe-core";
import type { Browser, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { cursorOn } from "./diff-page.js";
import { drawn } from "./drawn.js";
import { brokenLabels } from "./labels.js";
import { pickMore } from "./more.js";
import { launch } from "./pages.js";
import { now } from "./past-sessions.js";
import { settingsStub } from "./settings-bridge.js";

/** A review session in the built main window: its row, its layouts, its keys and what it says. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4175, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await launch();
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe("a review session", () => {
  // ⌘ is the shortcut key, as on a Mac.
  const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const waiting: InboxPull = {
    organization: "contoso",
    project: "web",
    projectId: "p-web",
    repository: "web-shop",
    repositoryId: "r-web-shop",
    id: 1482,
    title: "Checkout: retry failed card payments",
    author: { id: "anna", name: "Anna L." },
    created: new Date(now - 7_200_000).toISOString(),
    draft: false,
    source: "feature/payment-retry",
    target: "main",
    head: "abc123".padEnd(40, "0"),
    conflicts: false,
    reviewers: [],
    stats: { files: 2, added: 2, removed: 0 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
    url: "https://dev.azure.com/contoso/web/_git/web-shop/pullrequest/1482",
    me: "me",
    askedAs: "me",
    group: "waiting",
    firstRead: null,
    toWorkThrough: null,
  };
  const other: InboxPull = { ...waiting, id: 1490, title: "Bump the linter" };
  const changed = (path: string): FileDiff => ({
    path,
    status: "added",
    binary: false,
    added: 1,
    removed: 0,
    hunks: [
      {
        oldStart: 0,
        oldLines: 0,
        newStart: 1,
        newLines: 1,
        section: "",
        lines: [{ kind: "add", text: "export const tries = 3;", new: 1 }],
      },
    ],
    blob: path,
  });
  const { organization, repositoryId, repository, source, id, title } = waiting;
  const about = { organization, repositoryId, repository, source, id, title };
  const ordinary: SessionInfo = { id: "1", cwd: "/Users/me/Projects/shop", state: "running", startedAt: now };
  const data: BridgeData = {
    past: [],
    sessions: [ordinary],
    waiting: [],
    inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [other, waiting], failures: [], error: null },
    diffs: [],
    pullDiffs: [changed("src/a.ts"), changed("src/b.ts")],
    review: {
      id: "2",
      cwd: "/Users/me/pull-clones/contoso/r-web-shop-pr-1482",
      state: "running",
      startedAt: now,
      readOnly: true,
      pull: about,
    },
  };
  const open = async (over: Partial<BridgeData> = {}) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent: MAC });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.addInitScript(installBridge, withEntries({ ...data, ...over }));
    await page.goto(url);
    return { page, errors };
  };
  const row = (page: Page) => page.locator(".kd-sidebar .kd-session", { hasText: "!1482" });
  const start = async (page: Page) => {
    // The window's keys act once its first effects have run, which its row being drawn shows.
    await page.locator(".kd-sidebar .kd-session").first().waitFor();
    await page.keyboard.press("Meta+Shift+p");
    await page.locator(".kd-list-row", { hasText: "!1482" }).click();
    await page.keyboard.press("Enter");
    await page.getByRole("region", { name: "Review !1482" }).waitFor();
  };
  /** To the review's Files, since it opens on Overview. */
  const toFiles = (page: Page) =>
    page
      .getByRole("region", { name: "Review !1482", exact: true })
      .getByRole("tab", { name: /^Files/ })
      .click();

  it("opens from Start review in a row of its own, once, and Esc goes back to its row in the inbox", async () => {
    const { page, errors } = await open();
    await start(page);
    expect(await page.locator(".kd-sidebar .kd-session").count()).toBe(2);
    expect(await row(page).getAttribute("aria-current")).toBe("true");
    expect(await row(page).locator(".kd-session-name").textContent()).toBe(
      "!1482 Checkout: retry failed card payments",
    );
    expect(await row(page).locator(".kd-session-path").textContent()).toBe("web-shop @ feature/payment-retry");
    await row(page).getByText("Reviewing · 0 of 2 files").waitFor();
    await page.keyboard.press("Tab");
    await page.getByRole("article").first().waitFor();
    // The review's keys act in it, and its row follows.
    await page.keyboard.press("v");
    await row(page).getByText("Reviewing · 1 of 2 files").waitFor();
    expect(await page.locator(".kd-crumb-place").textContent()).toBe("Azure DevOps");
    expect(await page.locator(".kd-window-status").textContent()).toBe("Reviewing !1482 · 0 comments drafted");
    await page.keyboard.press("Escape");
    const picked = page.locator(".kd-list-rows > [data-picked]");
    await picked.waitFor();
    expect(await picked.textContent()).toContain("!1482");
    await page.waitForFunction(() => document.activeElement?.classList.contains("kd-list-title"));
    await page.keyboard.press("Enter");
    await row(page).getByText("Reviewing · 1 of 2 files").waitFor();
    expect(await page.locator(".kd-sidebar .kd-session").count()).toBe(2);
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("sits beside an ordinary session, and takes ⌘P only while it is the one shown", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "1" },
      ],
    });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    await review.waitFor();
    await page.keyboard.press("Meta+p");
    expect(await page.getByRole("dialog").count()).toBe(0);
    // A click in the quiet review shows it, as a click in any pane does, and moves nothing under the pointer.
    const top = (await review.boundingBox())?.y;
    await review.getByText("!1482", { exact: true }).click();
    await page.locator('.kd-workspace-pane[data-focused][aria-label^="!1482"]').waitFor();
    expect((await review.boundingBox())?.y).toBe(top);
    await page.keyboard.press("Meta+p");
    await page.getByRole("dialog").waitFor();
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it.each(["dark", "light"] as const)(
    "keeps Ask Claude's conversation in the rail, and in a sheet without it (%s)",
    async (mode) => {
      const said = (content: string) => ({ type: "text" as const, content });
      const readPay = {
        type: "tool-call" as const,
        id: "r1",
        name: "Read",
        arguments: "",
        input: { file_path: "/Users/me/pull-clones/contoso/r-web-shop-pr-1482/src/pay.ts" },
        state: "input-complete" as const,
      };
      const hello = {
        type: "hello",
        context: { cwd: "/Users/me/pull-clones/contoso/r-web-shop-pr-1482", forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: "review",
        messages: [
          { id: "u1", role: "user", parts: [said("About `src/a.ts`, line 1:\n\nWhat happens on the third failure?")] },
          {
            id: "a1",
            role: "assistant",
            parts: [
              said(
                "The order is marked **failed** and nothing tells the shopper:\n\n- `src/a.ts:1` caps the tries at 3.\n- `src/b.ts:1` gives up without a word.",
              ),
            ],
          },
          {
            id: "p1",
            role: "user",
            parts: [
              said(
                "Push 3 to !1482 came in, and the working folder is at it now.\n\nIt tells the shopper when the last try fails.\n\nThe open threads:\n\n- src/a.ts:1, answered: The cap has a test now.\n- src/b.ts:1, not answered: It still gives up without a word.",
              ),
            ],
          },
          { id: "u3", role: "user", parts: [said("Worth a comment?")] },
          {
            id: "a3",
            role: "assistant",
            parts: [
              {
                type: "tool-call",
                id: "s1",
                name: "mcp__moonvane_review__suggest_comment",
                arguments: "",
                input: { path: "src/b.ts", line: 1, text: "Should the shopper hear that the payment failed?" },
                state: "input-complete",
              },
              {
                type: "tool-result",
                toolCallId: "s1",
                content: `A draft for the reviewer at src/b.ts:1, commit ${waiting.head}. It isn't posted.`,
                state: "complete",
              },
              said("Yes, on the give-up."),
            ],
          },
          { id: "u2", role: "user", parts: [said("Is there a test for it?")] },
          { id: "a2", role: "assistant", parts: [readPay] },
        ],
        cards: [],
        openScreens: [],
        busy: true,
        handover: null,
        stopped: false,
      };
      const { page, errors } = await open({
        sessions: [ordinary, ...(data.review ? [data.review] : [])],
        said: { "2": [hello] },
      });
      await page.emulateMedia({ colorScheme: mode });
      await row(page).click();
      await toFiles(page);
      const review = page.getByRole("region", { name: "Review !1482", exact: true });
      const chat = page.getByRole("region", { name: "Ask Claude", exact: true });
      await page.getByRole("complementary", { name: "Context" }).getByText("Claude is reading pay.ts.").waitFor();
      const theme = mode === "dark" ? "mocha" : "latte";
      await page.screenshot({ path: resolve(shots, `review-chat-rail-${theme}.png`) });
      await page.addScriptTag({ content: axe.source });
      // A link to a line is named "Open src/a.ts line 1", in every chat, where it reads src/a.ts:1.
      const rules = { rules: { "label-content-name-mismatch": { enabled: false } } };
      const found = (await page.evaluate(`axe.run(".kd-pull-rail", ${JSON.stringify(rules)})`)) as axe.AxeResults;
      expect(found.violations.map((v) => v.id)).toEqual([]);
      // What Claude suggested stands at its line, folded until you open it.
      await page.getByRole("region", { name: "Claude's suggestion on line 1" }).waitFor();
      // A line it cites opens in Files.
      await chat.getByRole("button", { name: "Open src/b.ts line 1 in Files" }).first().click();
      await page.waitForFunction(
        () => document.activeElement?.closest(".kd-review-file")?.getAttribute("aria-label") === "src/b.ts",
      );
      await page.keyboard.press("Meta+\\");
      await page.getByRole("complementary", { name: "Context" }).waitFor({ state: "detached" });
      await page.keyboard.press("Meta+l");
      await page.keyboard.type("And the refund?");
      await review.getByRole("region", { name: "Ask Claude about this PR" }).waitFor();
      await page.screenshot({ path: resolve(shots, `review-chat-sheet-${theme}.png`) });
      await page.setViewportSize({ width: 900, height: 680 });
      expect(await chat.getByRole("textbox").inputValue()).toBe("And the refund?");
      await page.screenshot({ path: resolve(shots, `review-chat-narrow-${theme}.png`) });
      // Wide again with the rail still hidden: the box stays, with the focus and what is typed.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.keyboard.type(" Is it safe?");
      expect(await chat.getByRole("textbox").inputValue()).toBe("And the refund? Is it safe?");
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );

  it.each(["dark", "light"] as const)(
    "answers about picked lines in a box under them (%s)",
    async (mode) => {
      const cwd = "/Users/me/pull-clones/contoso/r-web-shop-pr-1482";
      const said = (content: string) => ({ type: "text" as const, content });
      const code = ["export const tries = 3;", "export const wait = 500;", "export const onDecline = () => stop();"];
      const lines = code.map((text, i) => ({ kind: "add" as const, text, new: i + 1 }));
      const longer = { ...changed("src/a.ts"), added: 3 };
      longer.hunks = [{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 3, section: "", lines }];
      const about = `About \`src/a.ts\`, lines 1–2, which read:\n\n\`\`\`\n${code.slice(0, 2).join("\n")}\n\`\`\`\n\n`;
      const hello = {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: "review",
        messages: [
          {
            id: "u1",
            role: "user",
            parts: [said(`${about}Why three tries and not five?`)],
          },
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-call",
                id: "r1",
                name: "Read",
                arguments: "",
                input: { file_path: `${cwd}/src/b.ts`, offset: 1 },
                state: "input-complete",
              },
              { type: "tool-result", toolCallId: "r1", content: "…", state: "complete" },
              said(
                "The provider locks a card after **three** declines, so a fourth try can't succeed. `src/b.ts:1` counts them.",
              ),
            ],
          },
        ],
        cards: [],
        openScreens: [],
        busy: false,
        handover: null,
        stopped: false,
      };
      const { page, errors } = await open({
        sessions: [ordinary, ...(data.review ? [data.review] : [])],
        said: { "2": [hello] },
        pullDiffs: [longer, changed("src/b.ts")],
      });
      await page.emulateMedia({ colorScheme: mode });
      await row(page).click();
      await toFiles(page);
      const file = page.getByRole("article", { name: "src/a.ts" });
      // From the cursor, the line and the next one.
      await cursorOn(file, 1);
      await page.keyboard.press("Shift+ArrowDown");
      await page.keyboard.press("Shift+End");
      await page.keyboard.press("Meta+l");
      const box = file.getByRole("region", { name: "Ask Claude about lines 1–2" });
      await box.getByText("Why three tries and not five?").waitFor();
      await page.keyboard.type("Where is the limit set?");
      const theme = mode === "dark" ? "mocha" : "latte";
      await page.screenshot({ path: resolve(shots, `review-ask-lines-${theme}.png`) });
      await page.addScriptTag({ content: axe.source });
      // A link to a line is named "Open src/b.ts line 1", in every chat, where it reads b.ts:1.
      const rules = { rules: { "label-content-name-mismatch": { enabled: false } } };
      const found = (await page.evaluate(`axe.run(".kd-ask-under", ${JSON.stringify(rules)})`)) as axe.AxeResults;
      expect(found.violations.map((v) => v.id)).toEqual([]);
      // Between the second line and the third.
      const top = async (text: string) => (await file.getByText(text).first().boundingBox())?.y ?? 0;
      const at = (await box.boundingBox())?.y ?? 0;
      expect(at).toBeGreaterThan(await top("wait"));
      expect(at).toBeLessThan(await top("onDecline"));
      await page.keyboard.press("Enter");
      await box.getByRole("button", { name: /^Ask more/ }).waitFor();
      await page.screenshot({ path: resolve(shots, `review-ask-lines-asked-${theme}.png`) });
      await page.keyboard.press("Escape");
      await box.waitFor({ state: "detached" });
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );

  it.each(["dark", "light"] as const)("says in its row that a push needs you, until you open it (%s)", async (mode) => {
    const review = {
      ...(data.review as SessionInfo),
      push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: new Date(now - 12 * 60_000).toISOString() },
    };
    const { page, errors } = await open({ sessions: [ordinary, review] });
    await page.emulateMedia({ colorScheme: mode });
    await row(page).getByText("Needs you · push 3 answers 2 of 4 threads").waitFor();
    const theme = mode === "dark" ? "mocha" : "latte";
    await page.screenshot({ path: resolve(shots, `review-push-${theme}.png`) });
    // Needs you lists it too, and seeing it there isn't opening it.
    await page
      .getByRole("button", { name: /^Needs you/ })
      .first()
      .click();
    await page.getByRole("region", { name: "Your reviews" }).getByText("Anna L.: push 3 answers").waitFor();
    await page.getByText("Pushed by Anna L.").waitFor();
    await page.screenshot({ path: resolve(shots, `review-push-needs-you-${theme}.png`) });
    const looked = () => page.evaluate(() => (window as unknown as { looked: (string | null)[] }).looked);
    expect(await looked()).not.toContain("2");
    await page.keyboard.press("Enter");
    await expect.poll(looked).toContain("2");
    await page.close();
    expect(errors).toEqual([]);
  });

  it("leaves a review where it is when its own push brings you back to the window", async () => {
    const review = {
      ...(data.review as SessionInfo),
      push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: null },
    };
    // The bridge keeps the push waiting, as main does until it hears that the review was seen.
    const { page, errors } = await open({ sessions: [ordinary, review] });
    await row(page).click();
    const shown = page.getByRole("region", { name: "Review !1482", exact: true });
    await shown.waitFor();
    await page.evaluate(() => (window as unknown as { jump: (id: string | null) => void }).jump(null));
    await drawn(page);
    expect(await shown.isVisible()).toBe(true);
    await page.close();
    expect(errors).toEqual([]);
  });

  it.each(["dark", "light"] as const)(
    "goes once its pull request ended, or asks about unsent drafts (%s)",
    async (mode) => {
      const review: SessionInfo = { ...(data.review as SessionInfo), ended: "completed" };
      const gone = { ...data.inbox, pulls: [other] } as Inbox;
      const archived = (page: Page) => page.evaluate(() => (window as unknown as { archived: string[] }).archived);
      const { page, errors } = await open({ sessions: [ordinary, review], inbox: gone });
      await page.getByText(/^!1482 .* was completed\. Its review is archived/).waitFor();
      expect(await archived(page)).toEqual(["2"]);

      const key = `${organization}/${repositoryId}/${id}`;
      const draft = { path: "src/a.ts", line: 1, removed: false, text: "Why three?", before: [], head: null };
      await page.evaluate(([k, d]) => localStorage.setItem("kladler.pullDrafts", JSON.stringify({ [k]: [d] })), [
        key,
        draft,
      ] as const);
      await page.reload();
      await page.emulateMedia({ colorScheme: mode });
      await row(page).click();
      const discard = page.getByRole("button", { name: "Discard 1 draft and archive" });
      await discard.waitFor();
      expect(await archived(page)).toEqual([]);
      await page.screenshot({ path: resolve(shots, `review-ended-${mode === "dark" ? "mocha" : "latte"}.png`) });
      await discard.click();
      await page.getByText(/^!1482 .* was completed\. Its review is archived/).waitFor();
      expect(await archived(page)).toEqual(["2"]);
      expect(await page.evaluate(() => localStorage.getItem("kladler.pullDrafts"))).toBe("{}");
      await page.close();
      expect(errors).toEqual([]);
    },
  );

  it("lays itself out for the pane it is in, not for the window", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "2" },
      ],
    });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const rail = review.getByRole("complementary", { name: "Context" });
    const tree = review.getByRole("navigation", { name: "Changed files" });
    await toFiles(page);
    // Half of a 1440px window: one column, with Finish review inside it and the files behind a button.
    await review.getByText("0 of 2 files viewed").waitFor();
    const box = await review.boundingBox();
    const finish = await review.getByRole("button", { name: /^Finish review/ }).boundingBox();
    if (!box || !finish) throw new Error("The review has no Finish review");
    expect(finish.x + finish.width).toBeLessThanOrEqual(box.x + box.width);
    expect(await tree.count()).toBe(0);
    await review.getByRole("button", { name: "Files", exact: true }).last().click();
    await tree.waitFor();
    // Over the diffs it takes their whole height, at its own width.
    const over = await tree.evaluate((nav) => {
      const beside = nav.parentElement?.parentElement?.getBoundingClientRect().height ?? 0;
      return { left: beside - nav.getBoundingClientRect().height, width: nav.getBoundingClientRect().width };
    });
    expect(over).toEqual({ left: 0, width: 300 });
    // The heads of the files under it, which stick to the top of the diffs, stay under it.
    const onTop = await tree.evaluate((nav) => {
      const { right } = nav.getBoundingClientRect();
      const heads = [...(nav.closest(".kd-pull-review")?.querySelectorAll(".kd-review-file-head") ?? [])];
      return heads.map((head) => {
        const { left, top, height } = head.getBoundingClientRect();
        return nav.contains(document.elementFromPoint((left + right) / 2, top + height / 2));
      });
    });
    expect(onTop).toEqual([true, true]);
    // The leader's panel opens over it.
    await page.keyboard.press("Space");
    const leader = page.locator(".kd-leader");
    await leader.waitFor();
    const leaderOnTop = await leader.evaluate((panel) => {
      const nav = document.querySelector(".kd-review-list-over")?.getBoundingClientRect();
      const { top } = panel.getBoundingClientRect();
      if (!nav || nav.bottom <= top) throw new Error("The leader's panel isn't over the files");
      return panel.contains(document.elementFromPoint((nav.left + nav.right) / 2, (top + nav.bottom) / 2));
    });
    expect(leaderOnTop).toBe(true);
    await page.keyboard.press("Escape");
    await leader.waitFor({ state: "detached" });
    // Half of a wider window: the tree fits beside the diffs, the rail doesn't.
    await page.setViewportSize({ width: 1920, height: 900 });
    await review.and(page.locator(":not([data-narrow])")).waitFor();
    await tree.waitFor();
    // Finish review keeps to the header's end, one --space-4 in.
    const end = (at: string) => review.locator(at).evaluate((el) => el.getBoundingClientRect().right);
    expect((await end(".kd-pull-head")) - (await end(".kd-finish"))).toBe(16);
    // The list open over the diffs doesn't open again by itself.
    for (const mode of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await page.screenshot({ path: resolve(shots, `review-split-${mode}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await tree.waitFor({ state: "detached" });
    await page.setViewportSize({ width: 1920, height: 900 });
    await tree.waitFor();
    expect(await rail.count()).toBe(0);
    // Wider still: the rail comes too, and the progress fits the header beside Reviews and Finish review.
    await page.setViewportSize({ width: 2720, height: 900 });
    await rail.waitFor();
    await review.locator(".kd-pull-progress").waitFor();
    // In the narrowest pane, the review's tabs that don't fit go to a second row.
    await page.setViewportSize({ width: 960, height: 900 });
    await review.and(page.locator("[data-narrow]")).waitFor();
    const tabs = await review.getByRole("tab").all();
    expect(new Set(await Promise.all(tabs.map(async (t) => (await t.boundingBox())?.y))).size).toBe(2);
    expect(await brokenLabels(page)).toEqual([]);
    await page.screenshot({ path: resolve(shots, "review-split-narrowest.png") });
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("keeps what you are writing, and the focus, when its pane turns narrow", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "2" },
      ],
      threads: [
        {
          id: 7,
          status: "active",
          path: "src/a.ts",
          line: 1,
          removed: false,
          iteration: 1,
          comments: [{ id: 1, author: "Jonas B.", text: "Why three?", published: new Date(now).toISOString() }],
        },
      ],
    });
    await page.setViewportSize({ width: 1920, height: 900 });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const tree = review.getByRole("navigation", { name: "Changed files" });
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    await toFiles(page);
    await tree.waitFor();
    await review.getByRole("button", { name: "Reply" }).click();
    await page.keyboard.type("Azure asks for it");
    await page.setViewportSize({ width: 1440, height: 900 });
    await tree.waitFor({ state: "detached" });
    const reply = review.getByRole("textbox", { name: "Reply in thread 7" });
    await expect.poll(() => reply.innerText()).toBe("Azure asks for it");
    await expect.poll(focused).toBe("Reply in thread 7");
    await page.keyboard.press("Escape");
    // A question, back in the wide layout and then narrow again.
    await page.setViewportSize({ width: 1920, height: 900 });
    await tree.waitFor();
    await page.keyboard.press("Meta+l");
    await page.keyboard.type("Is it safe");
    await page.setViewportSize({ width: 1440, height: 900 });
    await tree.waitFor({ state: "detached" });
    await expect.poll(focused).toBe("Ask Claude about this PR");
    expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe("Is it safe");
    // The focus on a part that goes away is the review's, so its keys still work.
    await page.setViewportSize({ width: 1920, height: 900 });
    await tree.getByRole("button").first().focus();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(focused).toBe("Review !1482");
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  // The first is open in Pull requests, the second over its session: Settings must keep both.
  it.each([
    ["Pull requests", undefined],
    ["its session", data.review],
  ] as const)("keeps what you are writing in a review in %s while you are in Settings", async (_, review) => {
    const comment = { id: 1, author: "Jonas B.", text: "Why three?", published: new Date(now).toISOString() };
    const { page, errors } = await open({
      review,
      threads: [
        { id: 7, status: "active", path: "src/a.ts", line: 1, removed: false, iteration: 1, comments: [comment] },
      ],
    });
    await start(page);
    await toFiles(page);
    const region = page.getByRole("region", { name: "Review !1482" });
    await region.getByRole("button", { name: "Reply" }).click();
    await page.keyboard.type("Azure asks for it");
    await page.evaluate(settingsStub);
    await pickMore(page, "Settings");
    await page.getByRole("heading", { level: 1, name: "General" }).waitFor();
    expect(await region.isVisible()).toBe(false);
    // Keys are Settings' now: j walks its list, and moves nothing in the review behind.
    await page.keyboard.press("j");
    expect(await page.evaluate("document.activeElement.textContent")).toBe("Start");
    await page.keyboard.press("Escape");
    await region.waitFor();
    expect(await region.getByRole("textbox", { name: "Reply in thread 7" }).innerText()).toBe("Azure asks for it");
    await page.close();
    expect(errors).toEqual([]);
  });

  it("toggles zen mode in a pane that only the hidden sidebar makes wide, and ⌘L asks about its change, or leaves at the end", async () => {
    const pane = (session: string) => ({ kind: "pane" as const, id: `p${session}`, tabs: [session], active: session });
    const { page, errors } = await open({
      sessions: [ordinary, ...(data.review ? [data.review] : [])],
      workspaces: [
        { id: "w1", root: { kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("1"), b: pane("2") }, focus: "2" },
      ],
    });
    await page.setViewportSize({ width: 1600, height: 900 });
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const leave = page.getByRole("button", { name: "Leave zen" });
    await toFiles(page);
    await review.getByRole("button", { name: "Ask", exact: false }).first().waitFor();
    await review.focus();
    for (const _ of [1, 2]) {
      await page.keyboard.press("Shift+Z");
      await leave.waitFor();
      await page.keyboard.press("Shift+Z");
      await leave.waitFor({ state: "detached" });
    }
    await page.keyboard.press("Shift+Z");
    await leave.waitFor();
    await page.keyboard.press("Meta+l");
    const under = review.getByRole("region", { name: /^Ask Claude about lines? / });
    await expect.poll(() => under.getByRole("textbox").evaluate((el) => el === document.activeElement)).toBe(true);
    expect(await leave.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await under.waitFor({ state: "detached" });
    // The end has no change to ask about.
    const end = review.getByRole("region", { name: "The end of the changes" });
    while (!(await end.isVisible())) await page.keyboard.press("j");
    await page.keyboard.press("Meta+l");
    await leave.waitFor({ state: "detached" });
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label")))
      .toBe("Ask Claude about this PR");
    await page.keyboard.type("x");
    expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe("x");
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("keeps its layouts at the widths the window had them", async () => {
    const { page, errors } = await open();
    await start(page);
    await toFiles(page);
    const review = page.getByRole("region", { name: "Review !1482", exact: true });
    const rail = review.getByRole("complementary", { name: "Context" });
    const tree = review.getByRole("navigation", { name: "Changed files" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await rail.waitFor();
    await page.setViewportSize({ width: 1279, height: 900 });
    await rail.waitFor({ state: "detached" });
    await page.setViewportSize({ width: 960, height: 900 });
    await tree.waitFor();
    await page.setViewportSize({ width: 959, height: 900 });
    await tree.waitFor({ state: "detached" });
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("offers no way to a session that writes, from its menus and its keys", async () => {
    const { page, errors } = await open();
    await start(page);
    await row(page).click({ button: "right" });
    await page.getByRole("menuitem", { name: /Archive/ }).waitFor();
    const items = await page.getByRole("menuitem").allTextContents();
    expect(items.map((t) => t.replace(/[⌘⌫D›]+$/, ""))).toEqual([
      "Mark done",
      "Place in this workspace",
      "Move to group",
      "Pin workspace",
      "Move up⌥↑",
      "Move down⌥↓",
      "Archive",
    ]);
    await page.keyboard.press("Escape");
    expect(await page.getByRole("button", { name: "Hand off" }).count()).toBe(0);
    // The stub refuses to start, rename and hand off, which the status bar would say.
    for (const key of ["Meta+Alt+n", "Meta+r", "Meta+Shift+h", "Meta+Shift+r"]) await page.keyboard.press(key);
    expect(await page.getByRole("dialog").count()).toBe(0);
    expect(await page.locator(".kd-window-status").textContent()).toBe("Reviewing !1482 · 0 comments drafted");
    await page.close();
    expect(errors).toEqual([]);
  }, 30_000);

  it("says why there is no review once its pull request has left the inbox", async () => {
    const { page } = await open({
      sessions: data.review ? [data.review] : [],
      inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [other], failures: [], error: null },
    });
    await page.getByText(/^It isn't in your inbox any more/).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("heading", { name: "Pull requests" }).waitFor();
    await page.close();
  }, 30_000);

  it("opens the review in Pull requests when Claude may not read the code", async () => {
    const { page } = await open({ review: undefined });
    await start(page);
    expect(await page.locator(".kd-sidebar .kd-session").count()).toBe(1);
    await page.close();
  }, 30_000);

  it("shows the stopped session of a pull request Claude may no longer read, so its drafts have one place", async () => {
    const stopped: SessionInfo[] = data.review ? [{ ...data.review, state: "stopped" }] : [];
    const { page } = await open({ review: undefined, sessions: [ordinary, ...stopped] });
    await start(page);
    await row(page).and(page.locator("[aria-current]")).waitFor();
    await page
      .getByText("Settings › Accounts has Claude read no code in web-shop, so its session stays stopped.")
      .waitFor();
    await page.close();
  }, 30_000);
});

// @vitest-environment jsdom
import type { InboxPull, PullIteration, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeDrafts } from "../../../src/renderer/pulls/drafts.js";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { pushedSince } from "../../../src/renderer/pulls/pushed.js";
import { cursorLine, focusedFile } from "../../helpers/code-lines.js";
import "../../helpers/setup-ui-sdk.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");

const FILE = ["import card", "", "pay(card)", "later()", "", "export {}", "last()"];
const pay: FileDiff = {
  path: "src/pay.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b1",
  hunks: [
    {
      oldStart: 3,
      oldLines: 1,
      newStart: 3,
      newLines: 1,
      section: "",
      lines: [
        { kind: "del", old: 3, text: "fail(card)" },
        { kind: "add", new: 3, text: "pay(card)" },
      ],
    },
  ],
};
const docs: FileDiff = { ...pay, path: "docs/pay.md", blob: "b2" };

const steps: Step[] = [
  {
    title: "The card is charged",
    text: "A declined card is tried again.",
    path: "src/pay.ts",
    from: 3,
    to: 3,
    notes: [{ line: 3, text: "It doesn't read the order." }],
    remark: { kind: "bug", text: "A paid order is charged twice." },
  },
  {
    title: "It waits",
    text: "The next try comes later.",
    path: "src/pay.ts",
    from: 4,
    to: 90,
    notes: [],
    remark: { kind: "ask", text: "How long?" },
  },
];

const pull: InboxPull = {
  organization: "contoso",
  project: "Shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  repository: "web-shop",
  author: { id: "anna", name: "Anna Lind" },
  created: "2026-12-22T10:00:00Z",
  draft: false,
  source: "feature/cards",
  target: "main",
  head: "abc",
  conflicts: false,
  reviewers: [{ id: "me", name: "Sam K", vote: 0, required: true }],
  stats: { files: 2, added: 2, removed: 2 },
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  url: "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/7",
  me: "me",
  askedAs: "me",
  toWorkThrough: null,
  id: 7,
  title: "Take cards",
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  group: "waiting",
  firstRead: {
    state: "read",
    read: {
      summary: "The long summary.",
      order: [{ path: "docs/pay.md", why: "" }],
      comments: [{ path: "src/pay.ts", line: 3, text: "Can this charge twice?" }],
      signals: null,
      chapters: [
        { title: "Pay", story: "", note: "", paths: ["src/pay.ts"], minutes: 10 },
        { title: "Docs", story: "", note: "", paths: ["docs/pay.md"], minutes: 5 },
      ],
      walk: { lead: "Declined cards are tried again.", steps },
    },
  },
};

beforeEach(() => localStorage.clear());
// What was viewed is kept per pull request while the window is open, so each test gets its own.
let lastId = 0;
afterEach(cleanup);

type Setup = {
  read?: (blob: string) => Promise<string[]>;
  pushes?: PullIteration[];
  diff?: FileDiff[];
  over?: Partial<InboxPull>;
  readAgain?: () => Promise<void>;
  /** The file whose diff says the review is ready. */
  shows?: string;
  wrap?: boolean;
};
async function open({
  read = () => Promise.resolve(FILE),
  pushes = [],
  diff = [pay, docs],
  over = {},
  readAgain,
  shows = "src/pay.ts",
  wrap = false,
}: Setup = {}) {
  const lines = vi.fn(read);
  render(
    <PullReview
      pull={{ ...pull, id: ++lastId, ...over }}
      now={NOW}
      syncedAt="2026-12-22T12:00:00Z"
      diff={(_, range) => Promise.resolve(range ? [docs] : diff)}
      iterations={() => Promise.resolve(pushes)}
      pushRead={() => Promise.reject(new Error("No read"))}
      lines={lines}
      threads={() => Promise.resolve([])}
      post={() => Promise.reject(new Error("No post"))}
      onReviewing={() => undefined}
      readYours={undefined}
      readAgain={readAgain}
      onBack={() => undefined}
      wrap={wrap}
    />,
  );
  await screen.findByRole("article", { name: shows });
  fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
  return { overview: screen.getByRole("region", { name: "Overview tab" }), lines };
}

const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const side = () => screen.getByRole("complementary", { name: "Your review" });
const step = (no: number) => screen.getByRole("article", { name: `Step ${no}` });

describe("the walkthrough on a wide screen", () => {
  const wide = (width: number) => vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
  afterEach(() => vi.restoreAllMocks());

  it("opens every step at once, and only with room for three columns", async () => {
    wide(2039);
    await open();
    expect(screen.queryByRole("article", { name: "Step 2" })).toBeNull();
    cleanup();
    wide(2040);
    const { overview } = await open();
    expect(step(1).textContent).toContain("likely bugA paid order");
    expect(step(2).textContent).toContain("worth askingHow long?");
    expect(screen.queryByRole("navigation", { name: "Steps" })).toBeNull();
    expect(overview.textContent).toContain("1 more file isn't in these steps.");
  });

  it("steps, comments and opens Files from the current step", async () => {
    wide(3000);
    await open();
    const current = () => screen.getByRole("button", { current: "step" }).textContent;
    expect(current()).toContain("The card is charged");
    await waitFor(() => expect(step(2).textContent).toContain("last()"));
    press("j");
    expect(current()).toContain("It waits");
    press("c");
    const box = screen.getByRole("textbox", { name: "Comment on src/pay.ts lines 4–7" });
    expect(step(2).contains(box)).toBe(true);
    fireEvent.keyDown(box, { key: "Escape" });
    // A step's own Comment makes it the current one.
    fireEvent.click(within(step(1)).getByRole("button", { name: "Comment" }));
    expect(current()).toContain("The card is charged");
    expect(within(step(1)).getByRole("textbox")).toBeTruthy();
    fireEvent.keyDown(within(step(1)).getByRole("textbox"), { key: "Escape" });
    press("Enter");
    await waitFor(() => expect(cursorLine()).toBe("src/pay.ts 3"));
  });
});

describe("the walkthrough's keys (#1741)", () => {
  it("goes round the ends only with Wrap at the ends, and to them with gg, G, Home and End", async () => {
    for (const wrap of [false, true]) {
      await open({ wrap });
      const current = () => screen.getByRole("button", { current: "step" }).textContent;
      const [first, last] = ["The card is charged", "It waits"];
      press("ArrowUp");
      expect(current()).toContain(wrap ? last : first);
      press("End");
      expect(current()).toContain(last);
      press("ArrowDown");
      expect(current()).toContain(wrap ? first : last);
      press("Home");
      expect(current()).toContain(first);
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "G", shiftKey: true });
      expect(current()).toContain(last);
      press("g");
      press("g");
      expect(current()).toContain(first);
      cleanup();
    }
  });
});

describe("Overview's right column", () => {
  it("counts files and minutes as the header does, leaves generated files out and says so", async () => {
    await open({ diff: [pay, docs, { ...pay, path: "package-lock.json" }] });
    expect(side().textContent).toContain("0 of 2 files viewed~15 of 15 min left1 generated file isn't counted");
    fireEvent.click(screen.getByRole("tab", { name: "Files · 2" }));
    expect(document.querySelector(".kd-pull-head")?.textContent).toContain("0 of 2 viewed · ~15 min left");
    fireEvent.keyDown(screen.getByRole("article", { name: "docs/pay.md" }), { key: "v" });
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(side().textContent).toContain("1 of 2 files viewed~10 of 15 min left");
  });

  it("starts with S at the walkthrough's likely bug, then goes on where you left off", async () => {
    await open();
    expect(within(side()).getByRole("button", { name: /^Start with the riskiest file/ })).toBeTruthy();
    press("s");
    await waitFor(() => expect(focusedFile()).toBe("src/pay.ts"));
    press("v");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(within(side()).getByRole("button", { name: /^Continue where you left off/ })).toBeTruthy();
    press("s");
    await waitFor(() => expect(focusedFile()).toBe("docs/pay.md"));
  });

  it("has one primary action: Finish review only once every file is viewed", async () => {
    await open({ diff: [pay] });
    const primary = () =>
      screen.getAllByRole("button").filter((b) => b.dataset.variant === "primary" && !b.getAttribute("aria-label"));
    expect(primary().map((b) => b.textContent)).toEqual(["Start with the riskiest fileS"]);
    press("s");
    await waitFor(() => expect(focusedFile()).toBe("src/pay.ts"));
    press("v");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(primary().map((b) => b.textContent)).toEqual([expect.stringContaining("Finish review")]);
  });

  it("says whether it's ready, and names a policy that is not met or waits", async () => {
    const policy = (name: string, state: "passed" | "failed" | "running") => ({
      id: name,
      name,
      about: "other" as const,
      state,
      blocking: true,
    });
    const list = [policy("Build", "failed"), policy("Comments resolved", "running"), policy("Work item", "passed")];
    await open({ over: { checks: { build: "failed", policies: { passed: 1, required: 3 }, list }, reviewers: [] } });
    expect(side().textContent).toContain("PoliciesThe build failedBuild, not metComments resolved, waitingWork item");
    expect(side().textContent).not.toContain("Reviewers");
    expect(side().textContent).not.toContain("drafted");
  });
});

describe("Overview's states", () => {
  const main = () => screen.getByRole("region", { name: "Overview tab" });
  const small: FileDiff = { ...docs, added: 0 };
  const lock: FileDiff = { ...pay, path: "package-lock.json", added: 900 };

  it("says Claude is still reading, and lists the files biggest first to start on", async () => {
    await open({ diff: [small, lock, pay], over: { firstRead: { state: "reading" } } });
    expect(main().textContent).toContain("Claude is reading this pull request");
    const list = screen.getByRole("region", { name: "Files, biggest first" });
    expect(
      within(list)
        .getAllByRole("button")
        .map((b) => b.title),
    ).toEqual(["src/pay.ts", "docs/pay.md"]);
    expect(side().textContent).toContain("the time comes with the walkthrough");
    expect(within(side()).getByRole("button", { name: /^Start with the biggest file/ })).toBeTruthy();
    press("j");
    expect(within(list).getByRole("button", { current: true }).title).toBe("docs/pay.md");
    press("Enter");
    await waitFor(() => expect(focusedFile()).toBe("docs/pay.md"));
  });

  it("starts with the biggest file with S before Claude's read is in", async () => {
    await open({ diff: [small, pay], over: { firstRead: null } });
    expect(main().textContent).toContain("Claude hasn't read this push");
    press("s");
    await waitFor(() => expect(focusedFile()).toBe("src/pay.ts"));
  });

  it("says why Claude's read failed, reads again with R, and says when it can't", async () => {
    const readAgain = vi.fn(() => Promise.reject(new Error("Reading is off")));
    await open({ readAgain, over: { firstRead: { state: "failed", error: "It took over 10 minutes." } } });
    expect(within(main()).getByRole("alert").textContent).toContain("It took over 10 minutes.");
    expect(side().textContent).toContain("no time estimate");
    press("r");
    expect(readAgain).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r-web-shop", id: lastId });
    await waitFor(() => expect(within(main()).getByRole("alert").textContent).toContain("Reading is off"));
  });

  it("starts at step 1 when Claude found nothing risky, and says that is no proof", async () => {
    if (pull.firstRead?.state !== "read") throw new Error("The pull request is read");
    const { read } = pull.firstRead;
    const calm = { ...read, comments: [], walk: { lead: "Calm.", steps: steps.map((s) => ({ ...s, remark: null })) } };
    await open({ over: { firstRead: { state: "read", read: calm } } });
    expect(main().textContent).toContain("Claude found nothing to ask about. That isn't proof there are no bugs.");
    expect(within(side()).getByRole("button", { name: /^Start with step 1/ })).toBeTruthy();
    cleanup();
    await open();
    expect(main().textContent).not.toContain("proof");
  });

  const pushed = (id: number, paths: string[], over: Partial<PullIteration> = {}): PullIteration => ({
    id,
    author: "Anna Lind",
    created: "2026-12-22T10:00:00Z",
    head: `h${id}`,
    commits: [{ id: `c${id}`, message: "More" }],
    files: paths.length,
    paths,
    reviewed: false,
    ...over,
  });

  it("says what was pushed since your review, which steps it touches, and opens only that", async () => {
    const pushes = [
      pushed(1, ["src/pay.ts"], { reviewed: true }),
      pushed(2, ["docs/pay.md"]),
      pushed(3, ["src/pay.ts"]),
    ];
    await open({ pushes });
    await waitFor(() => expect(main().textContent).toContain("Anna Lind pushed 2 commits since you looked"));
    expect(main().textContent).toContain("2 files changed. Look at steps 1 and 2 again.");
    expect(screen.getAllByText("changed since you looked")).toHaveLength(2);
    expect(side().textContent).toContain("Review what's newS2 files, push 1 to 3");
    press("n");
    // The fake diff of a range holds only the docs.
    await waitFor(() => expect(screen.queryByRole("article", { name: "src/pay.ts" })).toBeNull());
    expect(await screen.findByRole("article", { name: "docs/pay.md" })).toBeTruthy();
  });

  it("knows what is new only from the push you saw", () => {
    const pushes = [pushed(1, ["a"]), pushed(2, ["b"]), pushed(3, ["c"])];
    const from = (opened: string | null, reviewed?: number) =>
      pushedSince(
        pushes.map((p) => ({ ...p, reviewed: p.id === reviewed })),
        opened,
      )?.range.from;
    expect(from("h3")).toBeUndefined();
    expect(from(null)).toBeUndefined();
    expect(from("h2")).toBe(2);
    // Opened at the latest, but your vote was on an earlier one.
    expect(from("h3", 1)).toBe(1);
    // Voted after the push it opened at.
    expect(from("h1", 3)).toBeUndefined();
    const two = pushedSince([pushed(1, ["a"]), pushed(2, ["a"]), pushed(3, ["a"], { author: "Jonas" })], "h1");
    expect(two?.title).toBe("2 commits pushed since you looked");
  });

  it("opens on the first step about what is new, until you go to another", async () => {
    if (pull.firstRead?.state !== "read") throw new Error("The pull request is read");
    const { read } = pull.firstRead;
    const moved = { lead: "Moved.", steps: steps.map((s, i) => (i === 1 ? { ...s, path: "docs/pay.md" } : s)) };
    const pushes = [pushed(1, [], { reviewed: true }), pushed(2, ["docs/pay.md"])];
    await open({ pushes, over: { firstRead: { state: "read", read: { ...read, walk: moved } } } });
    await waitFor(() => expect(step(2)).toBeTruthy());
    press("k");
    expect(step(1)).toBeTruthy();
  });

  it("shows what is new in the diffs, also when you were reading a chapter", async () => {
    const pushes = [pushed(1, [], { reviewed: true }), pushed(2, ["docs/pay.md"])];
    await open({ pushes });
    fireEvent.click(screen.getByRole("tab", { name: "Files · 2" }));
    // The rail starts hidden here. Chapter 1 holds only src/pay.ts.
    fireEvent.keyDown(screen.getByRole("region", { name: "Diffs" }), { key: "\\", metaKey: true });
    fireEvent.click(await screen.findByRole("button", { name: /^Read this chapter/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Show only what's new/ }));
    expect(await screen.findByRole("article", { name: "docs/pay.md" })).toBeTruthy();
  });

  it("doesn't call a pull request of only generated files viewed before you looked", async () => {
    await open({ diff: [{ ...pay, path: "package-lock.json" }], shows: "package-lock.json" });
    expect(main().textContent).not.toContain("You've viewed every file");
    expect(within(side()).getByRole("button", { name: /^Look at the generated files/ })).toBeTruthy();
  });

  it("offers only the comments Finish review sends, and says the others stay", async () => {
    writeDrafts(`contoso/r-web-shop/${lastId + 1}`, [
      { path: "src/pay.ts", line: 3, removed: false, text: "On an older push", head: "old" },
    ]);
    await open({ diff: [pay] });
    expect(side().textContent).toContain("1 other draft stays, above the files");
    press("s");
    await waitFor(() => expect(focusedFile()).toBe("src/pay.ts"));
    press("v");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(main().textContent).toContain("You've viewed every fileChoose a vote to finish.");
    expect(screen.queryByRole("region", { name: "Your comments" })).toBeNull();
  });

  it("lists your comments once every file is viewed, and leads to Finish review", async () => {
    await open({ diff: [pay] });
    press("c");
    fireEvent.change(await screen.findByRole("textbox"), { target: { value: "Read the order first?" } });
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", metaKey: true, ctrlKey: true });
    expect(screen.queryByRole("region", { name: "Your comments" })).toBeNull();
    press("s");
    await waitFor(() => expect(focusedFile()).toBe("src/pay.ts"));
    press("v");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(main().textContent).toContain("You've viewed every fileYour comment isn't posted yet.");
    expect(screen.getByRole("region", { name: "Your comments" }).textContent).toContain(
      "pay.ts:3Read the order first?",
    );
    const list = screen.getByRole("navigation", { name: "Steps" });
    expect(within(list).getAllByText("read")).toHaveLength(2);
    // Stepping on shows the step in their place.
    press("j");
    expect(step(1)).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Your comments" })).toBeNull();
    fireEvent.click(within(side()).getByRole("button", { name: /^Finish review/ }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});

describe("the walkthrough in Overview", () => {
  it("opens on the first step, with the real lines, Claude's note under its line and what to look at", async () => {
    const { overview } = await open();
    expect(overview.textContent).toContain("Declined cards are tried again.");
    expect(overview.textContent).not.toContain("The long summary.");
    const list = screen.getByRole("navigation", { name: "Steps" });
    expect(list.textContent).toContain("2 steps");
    expect(list.textContent).toContain("1 more file isn't in these steps.");
    expect(within(list).getByRole("button", { current: "step" }).textContent).toContain("The card is charged");
    expect(step(1).textContent).toMatch(
      /tried again\..*fail\(card\).*pay\(card\)It doesn't read the order\..*likely bugA paid order/,
    );
  });

  it("steps with J and K, and stops at both ends", async () => {
    await open();
    press("k");
    expect(step(1)).toBeTruthy();
    press("j");
    expect(step(2).textContent).toContain("worth askingHow long?");
    press("j");
    expect(step(2)).toBeTruthy();
    press("k");
    expect(step(1)).toBeTruthy();
  });

  it("goes on by key from a step picked in the list", async () => {
    await open();
    const row = within(screen.getByRole("navigation", { name: "Steps" })).getByRole("button", { name: /It waits/ });
    row.focus();
    fireEvent.click(row);
    expect(step(2)).toBeTruthy();
    press("k");
    expect(step(1)).toBeTruthy();
  });

  it("reads the lines the diff leaves out from the file, and stops where the file does", async () => {
    const { lines } = await open();
    press("j");
    await waitFor(() => expect(step(2).textContent).toContain("last()"));
    expect(step(2).textContent).toContain("later()");
    expect(step(2).textContent).not.toContain("pay(card)");
    expect(lines).toHaveBeenCalledWith("b1");
  });

  it("says so when the file can't be read", async () => {
    await open({ read: () => Promise.reject(new Error("no such blob")) });
    press("j");
    expect((await within(step(2)).findByRole("alert")).textContent).toBe("Couldn't read src/pay.ts: no such blob");
  });

  it("opens the step's line in Files with ↵, and is on the same step on the way back", async () => {
    await open();
    press("j");
    await waitFor(() => expect(step(2).textContent).toContain("last()"));
    press("Enter");
    expect(screen.getByRole("tab", { name: "Files · 2" }).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(cursorLine()).toBe("src/pay.ts 4"));
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    expect(step(2)).toBeTruthy();
  });

  it("drafts a comment on the step's lines with C, and shows it there", async () => {
    const { overview } = await open();
    press("j");
    await waitFor(() => expect(step(2).textContent).toContain("last()"));
    press("c");
    // The step runs past the end of the file; the comment doesn't.
    const box = screen.getByRole("textbox", { name: "Comment on src/pay.ts lines 4–7" });
    fireEvent.change(box, { target: { value: "How long does it wait?" } });
    // J is a letter in the box.
    fireEvent.keyDown(box, { key: "j" });
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(step(2).textContent).toContain("How long does it wait?");
    expect(within(overview).getByRole("complementary").textContent).toContain("1 comment drafted");
    // The box took the focus with it when it closed; the walkthrough's keys go on.
    press("k");
    expect(step(1)).toBeTruthy();
  });

  it("says which code a draft on part of a line is about, since the step doesn't mark it", async () => {
    writeDrafts(`contoso/r-web-shop/${lastId + 1}`, [
      {
        path: "src/pay.ts",
        line: 3,
        removed: false,
        text: "Which one?",
        head: "abc",
        part: { from: 4, to: 8, text: "card" },
      },
    ]);
    await open();
    await waitFor(() => expect(step(1).querySelector("blockquote")?.textContent).toBe("card"));
  });

  it("goes back to a comment being written rather than drop it for another step", async () => {
    await open();
    press("c");
    const box = screen.getByRole("textbox", { name: "Comment on src/pay.ts line 3" });
    fireEvent.change(box, { target: { value: "Half a thought" } });
    fireEvent.click(screen.getByRole("button", { name: /^Next/ }));
    expect(step(1).contains(document.activeElement)).toBe(true);
    expect(screen.getByDisplayValue("Half a thought")).toBe(document.activeElement);
  });

  it("is about the whole pull request, also after two pushes were compared", async () => {
    const push = (id: number) => ({
      id,
      author: "Anna Lind",
      created: "2026-12-22T11:00:00Z",
      head: `c${id}`,
      commits: [],
      files: 1,
      paths: ["docs/pay.md"],
      reviewed: false,
    });
    await open({ pushes: [push(1), push(2)] });
    fireEvent.click(await screen.findByRole("tab", { name: "Iterations · 2" }));
    fireEvent.keyDown(screen.getByRole("navigation", { name: "Pushes" }), { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("article", { name: "src/pay.ts" })).toBeNull());
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    await waitFor(() => expect(step(1).textContent).toContain("fail(card)"));
  });
});

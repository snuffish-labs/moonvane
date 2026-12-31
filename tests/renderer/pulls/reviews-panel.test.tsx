// @vitest-environment jsdom

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ContextType } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UNREAD_MS } from "../../../src/renderer/answer-key.js";
import type { WatchWaits } from "../../../src/renderer/chat/ChatColumn.js";
import { Reports } from "../../../src/renderer/pulls/findings.js";
import { keyOf } from "../../../src/renderer/pulls/next.js";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { SkillRuns } from "../../../src/renderer/pulls/skill-runs.js";
import type { ReviewReport } from "../../../src/shared/findings.js";
import type { ReviewSkills } from "../../../src/shared/review-skills.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import { running } from "../../helpers/running-session.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";
import { writeIn } from "../../helpers/write-in.js";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const changed: FileDiff = {
  ...{ path: "src/pay.ts", status: "modified", binary: false, added: 1, removed: 0, blob: "b" },
  hunks: [
    {
      ...{ oldStart: 3, oldLines: 0, newStart: 3, newLines: 1, section: "" },
      lines: [{ kind: "add", new: 3, text: "charge()" }],
    },
  ],
};
const HAS: ReviewSkills = {
  folder: "/Users/me/work/web-shop",
  skills: [
    { name: "team-review", description: "The team's rules", yours: false, usedAt: NOW - 24 * 60 * 60_000 },
    { name: "docs-review", description: "Words and links", yours: false },
    { name: "security-review", description: "", yours: true },
  ],
};

type Window = NonNullable<ContextType<typeof SkillRuns>>;
type Started = Window["sessions"][number];
let nextId = 9300;

/** The review of a pull request, in a window whose sessions `show` changes. */
async function open(given: { has?: ReviewSkills; reports?: Partial<ReviewReport>[]; asks?: boolean } = {}) {
  const pull: InboxPull = {
    ...{ organization: "contoso", project: "Shop", repository: "web-shop", projectId: "p", repositoryId: "r" },
    ...{ id: nextId++, title: "Retry payments", author: { id: "anna", name: "Anna Lind" }, draft: false },
    ...{ created: "2026-12-16T10:00:00Z", source: "retry", target: "main", head: "abc", conflicts: false },
    ...{ reviewers: [], stats: { files: 1, added: 1, removed: 0 }, tags: [], url: "https://dev.azure.com/x" },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    about: { description: "", workItems: [], titlesError: null },
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
    ...{ me: "me", askedAs: "me", group: "waiting", toWorkThrough: null, firstRead: null },
  };
  const calls = {
    skills: vi.fn(async () => given.has ?? HAS),
    start: vi.fn(async () => "7"),
    again: vi.fn(async () => undefined),
    open: vi.fn(),
  };
  const [run, asked] = [running(), running()];
  const onBack = vi.fn();
  let says: Parameters<WatchWaits>[0] = () => undefined;
  const watch: WatchWaits = (fn) => {
    says = fn;
    return () => undefined;
  };
  const waits = () => watch;
  /** Needs you holds your yes to a card of the review's. */
  const held = (id: string) => {
    const card = { id, kind: "approval", tool: "Bash", detail: "npm test", rule: null } as const;
    const answer = {
      sessionId: "7",
      card,
      since: NOW,
      outcome: "approved",
      said: "Allow",
      until: NOW + 5000,
    } as const;
    act(() => says(new Map([[id, NOW]]), new Map([[id, answer]])));
  };
  const reports = (given.reports ?? []).map((r) => ({
    ...{ by: "team-review", commit: "abc", at: "2026-12-16T11:48:00Z", findings: [] },
    ...r,
  }));
  const review = (sessions: readonly Started[]) => (
    <SkillRuns value={{ sessions, client: () => run.claude, waits, calls }}>
      <Reports value={reports.length > 0 ? { [keyOf(pull)]: reports } : {}}>
        <PullReview
          pull={pull}
          now={NOW}
          syncedAt=""
          diff={() => Promise.resolve([changed])}
          iterations={() => Promise.resolve([])}
          pushRead={() => Promise.reject(new Error("No read"))}
          lines={() => Promise.resolve([])}
          threads={() => Promise.resolve([])}
          post={() => Promise.reject(new Error("Nothing is posted here"))}
          onReviewing={() => undefined}
          readYours={undefined}
          onBack={onBack}
          {...(given.asks && { claude: asked.claude })}
        />
      </Reports>
    </SkillRuns>
  );
  const { rerender } = render(review([]));
  await screen.findByRole("tab", { name: "Files · 1" });
  /** team-review's session, as the window's list has it. */
  const shows = (over: Partial<Started> = {}, info: Partial<Started["info"]> = {}) =>
    rerender(
      review([
        {
          ...{ ring: "idle", status: "Idle", since: NOW - 4 * 60_000 },
          info: {
            ...{ id: "7", cwd: "/Users/me/work/web-shop", state: "running", startedAt: NOW - 4 * 60_000, turns: 1 },
            skill: { name: "team-review", pull },
            ...info,
          },
          ...over,
        },
      ]),
    );
  return { pull, calls, run, asked, onBack, shows, held };
}

const panel = () => screen.getByRole("complementary", { name: /^Reviews of !/ });
const inPanel = () => within(panel());
const row = async (name: string) => {
  const li = (await inPanel().findByText(name)).closest("li");
  if (!li) throw new Error(`No row of ${name}`);
  return li;
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", windowOf(false));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("opens on ⇧R with your review skills, starts the one you used last on ↵, and follows it in its chat", async () => {
  const { pull, calls, run, shows } = await open();
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("The team's rules · used yesterday");
  expect((await row("docs-review")).textContent).toContain("Words and links · from web-shop");
  expect((await row("security-review")).textContent).toContain("yours");
  expect(panel().textContent).toContain("Runs as a session of its own in ~/work/web-shop.");
  expect(document.activeElement).toBe(panel());
  pressKey("Enter");
  const key = { organization: "contoso", repositoryId: "r", id: pull.id };
  await waitFor(() => expect(calls.start).toHaveBeenCalledWith(key, "team-review", ""));

  shows({ ring: "working", status: "Working" });
  run.claude.sendChat(`/team-review ${pull.id}`);
  run.starts();
  run.writes("I read the team's rules first.");
  expect(await inPanel().findByText("I read the team's rules first.")).toBeTruthy();
  expect(inPanel().getByText(`/team-review ${pull.id}`)).toBeTruthy();
  const box = inPanel().getByRole("textbox", { name: "Message team-review" });
  writeIn(box, "Look at the webhook too");
  fireEvent.keyDown(box, { key: "Enter" });
  expect(await inPanel().findByText(/Look at the webhook too/)).toBeTruthy();
  fireEvent.click(inPanel().getByRole("button", { name: "Stop" }));
  expect(run.agent.interrupt).toHaveBeenCalled();
  fireEvent.click(inPanel().getByRole("button", { name: "‹ Reviews" }));
  expect(await row("team-review")).toBeTruthy();
});

it("offers no skill before you used one in the repository, so ↵ starts none", async () => {
  const skills = HAS.skills.map(({ usedAt: _, ...skill }) => skill);
  const { calls } = await open({ has: { ...HAS, skills } });
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("The team's rules · from web-shop");
  expect(panel().querySelector("[data-variant=primary]")).toBeNull();
  pressKey("Enter");
  expect(calls.start).not.toHaveBeenCalled();
});

it("shows what you wrote to it in the middle of its turn, where Claude read it", async () => {
  const { run, shows } = await open();
  shows({ ring: "working", status: "Working" });
  pressKey("Shift+R");
  fireEvent.click(await inPanel().findByRole("button", { name: "Follow, team-review" }));
  run.claude.sendChat("/team-review 1");
  run.starts();
  run.writes("I read the rules.");
  run.claude.sendChat("Look at the webhook too");
  fireEvent.click(await inPanel().findByRole("button", { name: /^Send now/ }));
  run.writes("The webhook is fine.");
  await inPanel().findByText("The webhook is fine.");
  const text = panel().textContent ?? "";
  const at = ["I read the rules.", "Look at the webhook too", "The webhook is fine."].map((t) => text.indexOf(t));
  expect(at).toEqual(at.toSorted((a, b) => a - b));
  expect(at).not.toContain(-1);
});

it("says what goes on once its turn is over, and since when", async () => {
  const { run, shows } = await open();
  const helper = { id: "t1", kind: "agent", description: "", startedAt: NOW - 3 * 60_000 } as const;
  shows({ ring: "working", status: "1 subagent works" }, { background: [helper, { ...helper, id: "t2" }] });
  pressKey("Shift+R");
  fireEvent.click(await inPanel().findByRole("button", { name: "Follow, team-review" }));
  expect(inPanel().getByText("2 subagents work · 3 min")).toBeTruthy();
  run.claude.sendChat("/team-review 1");
  run.starts();
  await waitFor(() => expect(inPanel().queryByText(/subagents work/)).toBeNull());
});

it("says in the header how long a review has worked, and that one waits for you", async () => {
  const { shows } = await open();
  const button = () => document.querySelector(".kd-reviews-button")?.textContent;
  expect(button()).toMatch(/^Reviews/);
  shows({ ring: "working", status: "Working" });
  expect(button()).toMatch(/4 min⇧R$/);
  shows({ ring: "waiting", status: "Needs you" });
  expect(button()).toMatch(/^Review waits/);
});

it("leads from a skill's row to what there is to do about its run", async () => {
  const found = { path: "src/pay.ts", line: 3, severity: "blocking", verified: true, title: "Charged twice" } as const;
  const finding = { ...found, happens: "", proof: "", fix: "", text: "Twice?" };
  const { pull, calls, shows } = await open({ reports: [{ findings: [finding] }] });
  shows();
  pressKey("Shift+R");
  const act = async (name: string) => fireEvent.click(await inPanel().findByRole("button", { name }));
  expect((await row("team-review")).textContent).toContain("1 finding · 12m ago");
  await act("See them, team-review");
  expect(screen.getByRole("tab", { name: "Findings · 1" }).getAttribute("aria-selected")).toBe("true");

  shows({ ring: "waiting", status: "Needs you" });
  await act("Answer, team-review");
  expect(inPanel().getByRole("textbox", { name: "Message team-review" })).toBeTruthy();
  await act("‹ Reviews");

  shows({}, { state: "stopped", error: "The folder is gone" });
  expect((await row("team-review")).textContent).toContain("Stopped: The folder is gone");
  await act("Review again, team-review");
  expect(calls.again).toHaveBeenCalledWith(
    expect.objectContaining({ id: "7", state: "stopped" }),
    `/team-review ${pull.id}`,
  );
});

it("doesn't take a review that broke off for one that is over", async () => {
  const { run, calls, shows } = await open();
  run.claude.sendChat("/team-review 1");
  run.starts();
  run.writes("I read the rules.");
  run.say({ type: "RUN_ERROR", message: "Overloaded" });
  shows();
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("Stopped");
  fireEvent.click(inPanel().getByRole("button", { name: "Review again, team-review" }));
  expect(calls.again).toHaveBeenCalledWith(expect.objectContaining({ isRunning: true }), expect.anything());
});

it("shows a review that waits for you also when its skill isn't listed", async () => {
  const { shows } = await open({ has: { folder: null, skills: [] } });
  shows({ ring: "waiting", status: "Needs you" });
  pressKey("Shift+R");
  fireEvent.click(await inPanel().findByRole("button", { name: "‹ Reviews" }));
  expect(inPanel().getByRole("button", { name: "Answer, team-review" })).toBeTruthy();
});

describe("what a review asks you", () => {
  /** A review that got to a command it has to ask about. */
  async function asks() {
    const opened = await open();
    const { run, shows } = opened;
    run.claude.sendChat("/team-review 1");
    run.starts();
    run.writes("I read the rules.");
    run.card("approval");
    shows({ ring: "waiting", status: "Needs you" });
    return { ...opened, sent: vi.spyOn(run.claude, "send") };
  }
  const allowed = { type: "answer", id: "c1", answer: { decision: "allow" } };

  it("stands in its chat, which Review waits leads to, and is answered there", async () => {
    const { calls, sent } = await asks();
    fireEvent.click(screen.getByRole("button", { name: /Review waits/ }));
    expect(inPanel().getByText("I read the rules.")).toBeTruthy();
    expect(inPanel().getByText("team-review is waiting for you")).toBeTruthy();
    expect(inPanel().getByText("npm test")).toBeTruthy();
    expect(inPanel().queryByText(/waits for your answer in the session/)).toBeNull();
    // Claude does nothing until then.
    expect(inPanel().queryByRole("status")).toBeNull();
    const allow = inPanel().getByRole("button", { name: /^Allow/ });
    allow.focus();
    fireEvent.click(allow);
    expect(sent).toHaveBeenCalledWith(allowed);
    expect(document.activeElement).toBe(panel());
    expect(calls.open).not.toHaveBeenCalled();
  });

  it("is led to from another skill's chat too, and closes on a second press and on Esc", async () => {
    await asks();
    pressKey("Shift+R");
    fireEvent.click(await inPanel().findByRole("button", { name: "‹ Reviews" }));
    pressKey("Shift+R", panel());
    expect(inPanel().getByText("team-review is waiting for you")).toBeTruthy();
    pressKey("Shift+R", panel());
    expect(screen.queryByRole("complementary", { name: /^Reviews of !/ })).toBeNull();
    pressKey("Shift+R");
    fireEvent.click(await inPanel().findByRole("button", { name: "‹ Reviews" }));
    pressKey("Escape", panel());
    expect(screen.queryByRole("complementary", { name: /^Reviews of !/ })).toBeNull();
  });

  it.each(["the panel", "its message box"])("is allowed with ⌘↵ in %s, once it could be read", async (at) => {
    const { sent } = await asks();
    pressKey("Shift+R");
    const on = at === "the panel" ? panel() : inPanel().getByRole("textbox", { name: "Message team-review" });
    act(() => on.focus());
    pressKey("Mod+Enter", on, { mac: false });
    expect(sent).not.toHaveBeenCalled();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + UNREAD_MS);
    pressKey("Mod+Enter", on, { mac: false });
    vi.mocked(Date.now).mockRestore();
    expect(sent).toHaveBeenCalledWith(allowed);
    // It is no key of the review's meanwhile.
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("leaves ⌘↵ to the review outside the panel", async () => {
    const { sent } = await asks();
    pressKey("Shift+R");
    expect(inPanel().getByRole("button", { name: /^Allow/ }).textContent).toMatch(/↵$/);
    act(() => screen.getByRole("tab", { name: "Files · 1" }).focus());
    expect(inPanel().getByRole("button", { name: /^Allow/ }).textContent).toBe("Allow");
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + UNREAD_MS);
    pressKey("Mod+Enter", screen.getByRole("tab", { name: "Files · 1" }), { mac: false });
    vi.mocked(Date.now).mockRestore();
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps the words you were writing to it while you look at the list", async () => {
    await asks();
    pressKey("Shift+R");
    writeIn(inPanel().getByRole("textbox", { name: "Message team-review" }), "Only read");
    fireEvent.click(inPanel().getByRole("button", { name: "‹ Reviews" }));
    fireEvent.click(await inPanel().findByRole("button", { name: "Answer, team-review" }));
    expect(inPanel().getByRole("textbox", { name: "Message team-review" })).toHaveProperty("value", "Only read");
  });

  it("is closed by what you write instead, which goes in at once", async () => {
    const { run } = await asks();
    pressKey("Shift+R");
    const box = inPanel().getByRole("textbox", { name: "Message team-review" });
    const instead = vi.spyOn(run.claude, "sendInstead");
    writeIn(box, "Only read the code");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(instead).toHaveBeenCalledWith("Only read the code", []);
  });

  it("is left alone where Needs you holds your answer to it", async () => {
    const { run, held } = await asks();
    pressKey("Shift+R");
    held("c1");
    expect(await inPanel().findByText("You allowed the command in Needs you")).toBeTruthy();
    const box = inPanel().getByRole("textbox", { name: "Message team-review" });
    const instead = vi.spyOn(run.claude, "sendInstead");
    writeIn(box, "And the webhook");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(instead).not.toHaveBeenCalled();
  });

  it("is a surface that only the session shows", async () => {
    const { calls, shows } = await open();
    shows({ ring: "waiting", status: "Needs you" });
    pressKey("Shift+R");
    fireEvent.click(await inPanel().findByRole("button", { name: "Open the session" }));
    expect(calls.open).toHaveBeenCalledWith("7");
  });
});

it("makes way for what you go to where it lies over the tab", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ ...windowOf(false)(query), matches: query.includes("1279") }));
  await open();
  pressKey("Shift+R");
  await row("team-review");
  fireEvent.click(screen.getByRole("tab", { name: "Threads · 0" }));
  expect(screen.queryByRole("complementary", { name: /^Reviews of !/ })).toBeNull();
});

it("offers to review again once more was pushed", async () => {
  const { shows } = await open({ reports: [{ commit: "older" }] });
  shows();
  pressKey("Shift+R");
  expect((await row("team-review")).textContent).toContain("No findings · 12m ago, before the latest push");
  expect(inPanel().getByRole("button", { name: "Review again, team-review" })).toBeTruthy();
});

it("starts the skill a slash names from Ask Claude's box, with its flags, and asks the rest", async () => {
  const { calls, asked } = await open({ asks: true });
  pressKey("Shift+R");
  await row("security-review");
  const box = inPanel().getByRole("textbox", { name: "Ask Claude about this PR" });
  const say = (text: string) => {
    writeIn(box, text);
    fireEvent.keyDown(box, { key: "Enter" });
  };
  say("/security-review --strict src");
  await waitFor(() => expect(calls.start).toHaveBeenCalledWith(expect.anything(), "security-review", "--strict src"));
  await waitFor(() => expect(box).toHaveProperty("value", ""));
  say("/nobody");
  expect((await inPanel().findByRole("alert")).textContent).toBe("There is no review skill named nobody here.");
  expect(asked.agent.send).not.toHaveBeenCalled();
  // What didn't start is still there to change.
  expect(box).toHaveProperty("value", "/nobody");
  say("/src/pay.ts charges twice?");
  await waitFor(() => expect(asked.agent.send).toHaveBeenCalled());
});

it("says why there is no skill to start, and why one didn't start", async () => {
  await open({ has: { folder: null, skills: [] } });
  pressKey("Shift+R");
  expect(await inPanel().findByText(/knows no folder of web-shop on this computer/)).toBeTruthy();
  cleanup();
  await open({ has: { folder: "/w", skills: [], onPull: true } });
  pressKey("Shift+R");
  expect(await inPanel().findByText(/has this pull request checked out/)).toBeTruthy();
  cleanup();
  await open({ has: { folder: null, skills: [], off: true } });
  pressKey("Shift+R");
  expect(await inPanel().findByText(/has Claude read no code in web-shop/)).toBeTruthy();
  cleanup();
  const { calls } = await open();
  calls.start.mockRejectedValue(new Error("The folder is gone"));
  pressKey("Shift+R");
  fireEvent.click(await inPanel().findByRole("button", { name: "Start, security-review" }));
  expect((await inPanel().findByRole("alert")).textContent).toBe("Couldn't start security-review: The folder is gone");
});

it("closes on Esc and gives the review its keys back, rather than leaving it", async () => {
  const { onBack } = await open();
  pressKey("Shift+R");
  await row("team-review");
  pressKey("Escape");
  expect(screen.queryByRole("complementary", { name: /^Reviews of !/ })).toBeNull();
  expect(onBack).not.toHaveBeenCalled();
  expect(document.activeElement).not.toBe(document.body);
  pressKey("Escape");
  expect(onBack).toHaveBeenCalled();
});

it.each(NEW_KEYS)("opens on %s once that is its key, which its button shows", async (key) => {
  bindKeys({ "pull.reviews": key });
  await open();
  pressKey("Shift+R");
  expect(screen.queryByRole("complementary", { name: /^Reviews of !/ })).toBeNull();
  pressKey(key, document.activeElement ?? document.body, { mac: false });
  expect(await row("team-review")).toBeTruthy();
  expect(document.querySelector(".kd-reviews-button")?.textContent).not.toContain("⇧R");
});

it("has the box ⌘L goes to while it is open, also of a run where the review has no session", async () => {
  const { shows } = await open();
  shows({ ring: "working", status: "Working" });
  pressKey("Shift+R");
  fireEvent.click(await inPanel().findByRole("button", { name: "Follow, team-review" }));
  pressKey("Mod+L", panel(), { mac: false });
  expect(document.activeElement).toBe(inPanel().getByRole("textbox", { name: "Message team-review" }));
  cleanup();
  await open({ asks: true });
  pressKey("Shift+R");
  await row("team-review");
  pressKey("Mod+L", panel(), { mac: false });
  expect(document.activeElement).toBe(inPanel().getByRole("textbox", { name: "Ask Claude about this PR" }));
});

it("stands in the context rail's place, which ⌘\\ brings back", async () => {
  await open();
  fireEvent.click(screen.getByRole("tab", { name: "Files · 1" }));
  await screen.findByRole("article", { name: "src/pay.ts" });
  const rail = () => document.querySelector(".kd-pull-rail");
  expect(rail()).not.toBeNull();
  pressKey("Shift+R", screen.getByRole("tab", { name: "Files · 1" }));
  await row("team-review");
  expect(rail()).toBeNull();
  pressKey("Mod+\\", panel(), { mac: false });
  expect(rail()).not.toBeNull();
  expect(screen.queryByRole("complementary", { name: /^Reviews of !/ })).toBeNull();
});

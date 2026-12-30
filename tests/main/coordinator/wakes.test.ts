import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Card,
  type HostMsg,
  type MainMsg,
  type SaidBy,
  TURN_FLAG,
  type WaitingSurface,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WAKE_MS, Wakes } from "../../../src/main/coordinator/wakes.js";
import {
  type FolderLeft,
  GONE_MS,
  type SessionProcess,
  Sessions,
  type WouldConflict,
} from "../../../src/main/sessions/sessions.js";
import { workLeftIn } from "../../../src/main/sessions/work-left.js";
import type { Checked } from "../../../src/shared/test-runs.js";

/** A session's host process, which is ready at once: what crosses the process boundary is faked, nothing else. */
class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = new EventEmitter() as unknown as NodeJS.ReadableStream;
  posted: MainMsg[] = [];
  constructor() {
    super();
    queueMicrotask(() => this.say({ type: "ready" }));
  }
  say(msg: HostMsg): void {
    this.emit("message", msg);
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const CLAUDE = "11111111-1111-4111-8111-111111111111";
const TESTS_PASSED: Checked = { tests: "passed", count: 318 };

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-wakes-")));
  // Only what the wakes and the sessions wait on: git and files run on.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: new Date(2026, 11, 23, 8, 58) });
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args]);

/** A coordinator in shop-web that started two sessions, #4211 and #4220, all of them idle. */
async function setup() {
  const web = join(root, "shop-web");
  mkdirSync(web);
  const forked = new Map<string, FakeProcess>();
  const said: UIMessage[] = [];
  const cards = new Set<string>();
  /** The folders that aren't there any more. */
  const gone = new Set<string>();
  const sessions: Sessions = new Sessions(
    (_cwd, _start, id) => {
      const p = new FakeProcess();
      forked.set(id, p);
      return p;
    },
    {
      forked: () => {},
      changed: () => {},
      died: () => {},
      message: (id, msg) => wakes.heard(id, msg),
      exited: (id) => wakes.exited(id),
      isGone: (cwd) => gone.has(cwd),
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );
  const conversation = vi.fn(async (_claude: string) => said);
  const checked = vi.fn(async (_claude: string, _cwd: string): Promise<Checked | null> => TESTS_PASSED);
  const failed = vi.fn();
  const wakes: Wakes = new Wakes({
    sessions: () => sessions,
    nameOf: (id) => sessions.list().find((s) => s.id === id)?.title ?? "untitled",
    cardWaits: (id) => cards.has(id),
    conversation,
    lastCalls: async () => [],
    checked,
    workLeft: workLeftIn,
    words: { tookBack: () => [], noteBack: () => undefined },
    ...{ planOf: () => null, afterPhase: () => null },
    limits: () => ({ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null }),
    failed,
  });
  const coordinator = await sessions.start(web, null, null, "Coordinator · shop-web", null, null, null, {
    mode: null,
    model: null,
  });
  const filter = await sessions.startFor(coordinator, web, "#4211 Date filter", "Fix the date filter.");
  const upgrade = await sessions.startFor(coordinator, web, "#4220 Dependency upgrade", "Upgrade.");
  const say = (id: string, ...msgs: HostMsg[]) => {
    for (const msg of msgs) forked.get(id)?.say(msg);
  };
  /** The coordinator's turn on a wake, which Claude gets then. */
  const wakeTurn = () => say(coordinator, { type: "work" }, { type: "said" }, { type: "turn" }, { type: "idle" });
  /** Claude's turn in a session, from the message it is on to its end. */
  const turn = (id: string, ...during: HostMsg[]) =>
    say(id, { type: "work" }, { type: "turn" }, ...during, { type: "idle" });
  /** What the coordinator was woken with. */
  const woken = () =>
    (forked.get(coordinator)?.posted ?? []).flatMap((m) => (m.type === "say" ? [{ text: m.text, by: m.by }] : []));
  /** Its wakes once `count` of them went: a turn's end is told once what Claude said in it was read. */
  const wokenTimes = async (count: number) => {
    await vi.waitFor(() => expect(woken()).toHaveLength(count));
    return woken();
  };
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  return {
    ...{ web, gone, sessions, wakes, forked, said, cards, conversation, checked, failed },
    ...{ coordinator, filter, upgrade, say, turn, wakeTurn, woken, wokenTimes, wait },
  };
}

const message = (role: "user" | "assistant", content: string): UIMessage => ({
  id: `${role}-${content}`,
  role,
  parts: [{ type: "text", content }],
});

const END_DATE: Card = {
  id: "q1",
  kind: "question",
  questions: [
    {
      question: "Should the end date be included?",
      header: "End date",
      multiSelect: false,
      options: [
        { label: "Include it", description: "As the old list did" },
        { label: "Leave it out", description: "As the API does" },
      ],
    },
  ],
};

const wakeBy = (headline: string, more = 0, at = new Date(2026, 11, 23, 8, 58).getTime()): SaidBy => ({
  who: "moonvane",
  label: "wake",
  wake: { at, headline, more, sent: expect.any(Number) },
});

describe("waking a coordinator", () => {
  it("tells what happened within a minute of the first fact in one wake, in order, each with its time and session", async () => {
    const s = await setup();
    s.say(s.upgrade, { type: "sent", text: "Take the\nnew lockfile" });
    await s.wait(WAKE_MS / 2);
    s.say(s.filter, { type: "card", card: END_DATE });
    await s.wait(WAKE_MS / 2 - 1);
    s.say(s.filter, {
      type: "card-closed",
      id: "q1",
      outcome: { answer: { answers: { "Should it?": "Include it" } } },
    });
    expect(s.woken()).toEqual([]);
    await s.wait(1);
    expect(s.woken()).toEqual([
      {
        text: [
          `08:58 [#4220 Dependency upgrade](session:${s.sessions.linkOf(s.upgrade)}) got a message from the person: “Take the new lockfile”`,
          `08:58 [#4211 Date filter](session:${s.sessions.linkOf(s.filter)}) put up a question card for the person: “Should the end date be included?” Options: “Include it”, “Leave it out”.`,
          `08:58 [#4211 Date filter](session:${s.sessions.linkOf(s.filter)}) got the person's answer to its card: “Should it?” “Include it”`,
        ].join("\n"),
        by: wakeBy("#4220 took up your reply", 2),
      },
    ]);
    expect(s.woken()[0]?.by?.wake?.sent).toBe(new Date(2026, 11, 23, 8, 59).getTime());
    // Told once, and nothing wakes it while nothing happens.
    s.wakeTurn();
    await s.wait(60 * WAKE_MS);
    expect(s.woken()).toHaveLength(1);
  });

  it("tells a turn's end with the task and Claude's last words in that turn, cut", async () => {
    const s = await setup();
    s.say(s.upgrade, { type: "session", id: CLAUDE });
    s.sessions.describe(s.upgrade, "Upgrade the dependencies");
    s.said.push(
      message("user", "Upgrade"),
      message("assistant", "Looking."),
      message("assistant", "Installed.\n\nDone."),
    );
    s.said.push(message("user", "Queued"));
    s.turn(s.upgrade);
    await s.wait(WAKE_MS);
    const [first] = await s.wokenTimes(1);
    const link = `[#4220 Dependency upgrade](session:${s.sessions.linkOf(s.upgrade)})`;
    expect(first).toEqual({
      text: `08:58 ${link} ended a turn. Its last answer: “Installed. Done.”`,
      by: wakeBy("#4220 ended a turn"),
    });
    expect(s.conversation).toHaveBeenCalledWith(CLAUDE);
    s.wakeTurn();

    const ranAt = (startedAt: number) => ({ [TURN_FLAG]: { startedAt, endedAt: startedAt + 1, end: "done" } });
    s.said.push({ ...message("user", "Go on"), metadata: ranAt(Date.now()) });
    s.turn(s.upgrade);
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(2))[1]?.text).toMatch(/It said nothing in it\.$/);
    s.wakeTurn();

    // The window sends a queued message as the turn ends: Claude's answer to that isn't this turn's.
    s.said.push(message("assistant", "a".repeat(600)));
    s.said.push({ ...message("user", "And then"), metadata: ranAt(Date.now() + 5) }, message("assistant", "Later."));
    s.said.push(message("user", "And after that"));
    s.turn(s.upgrade);
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(3))[2]?.text).toMatch(/: “a{499}…”$/);
  });

  it("says what a session started and goes on after that still runs once its turn is over", async () => {
    const s = await setup();
    const tests = { id: "b1", kind: "shell", description: "Run the tests", startedAt: 1 };
    const server = { ...tests, description: "Start the dev server", server: true as const };
    s.say(s.upgrade, { type: "background", tasks: [tests, server] });
    s.turn(s.upgrade);
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(1))[0]?.text).toContain("ended a turn. What it started still runs: “Run the tests”.");
  });

  it("says that there is nowhere to push to, and that a command can have made edits it doesn't see", async () => {
    const s = await setup();
    git(s.web, "init", "-q", "-b", "main");
    git(s.web, "commit", "-q", "--allow-empty", "-m", "First");
    s.checked.mockResolvedValue(null);
    s.say(s.upgrade, { type: "session", id: CLAUDE });
    s.turn(s.upgrade, { type: "work-done" });
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(1))[0]?.text).toContain(
      "MoonVane checked: no edits seen, though a command can have made some; nothing left to commit, and no remote to push to.",
    );
  });

  it("says a session is done with what MoonVane's check found and what isn't pushed", async () => {
    const s = await setup();
    git(s.web, "init", "-q", "-b", "main");
    git(root, "init", "-q", "--bare", "origin.git");
    git(s.web, "remote", "add", "origin", join(root, "origin.git"));
    writeFileSync(join(s.web, "a.txt"), "a\n");
    git(s.web, "add", ".");
    git(s.web, "commit", "-q", "-m", "First");
    git(s.web, "commit", "-q", "--allow-empty", "-m", "Second");
    writeFileSync(join(s.web, "b.txt"), "b\n");
    s.say(s.upgrade, { type: "session", id: CLAUDE });
    s.turn(s.upgrade, { type: "work-done" });
    await s.wait(WAKE_MS);
    const [first] = await s.wokenTimes(1);
    expect(first?.by).toEqual(wakeBy("#4220 reported that it is done"));
    expect(first?.text).toContain(
      "reported that it is done. MoonVane checked: 318 tests passed after its last edit; 2 commits not pushed, 1 file not committed.",
    );
    expect(s.checked).toHaveBeenCalledWith(CLAUDE, s.web, null);
    s.wakeTurn();

    // More work after it said so: that turn's end is an ordinary one.
    s.turn(s.upgrade, { type: "work-done" }, { type: "work" });
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(2))[1]?.by).toMatchObject({ wake: { headline: "#4220 ended a turn" } });
  });

  it("tells with a turn's end what the session asks in its chat, but not of one that says it is done", async () => {
    const s = await setup();
    const asked = { question: "Should I add it?", at: Date.now() };
    s.turn(s.upgrade);
    s.say(s.upgrade, { type: "asked", asked });
    await s.wait(WAKE_MS);
    const [first] = await s.wokenTimes(1);
    expect(first?.by).toEqual(wakeBy("#4220 ended a turn with a question"));
    expect(first?.text).toMatch(/ ended a turn with a question in its chat: “Should I add it\?”\. It said nothing/);
    s.wakeTurn();

    s.turn(s.upgrade, { type: "work-done" });
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(2))[1]?.by).toMatchObject({ wake: { headline: "#4220 reported that it is done" } });
    s.wakeTurn();

    // One it gave with its report waits for an answer, so it isn't done yet.
    s.turn(s.upgrade, { type: "work-done" });
    s.say(s.upgrade, { type: "asked", asked: { ...asked, answers: ["Yes", "No"] } });
    await s.wait(WAKE_MS);
    const third = (await s.wokenTimes(3))[2];
    expect(third?.by).toMatchObject({ wake: { headline: "#4220 ended a turn with a question" } });
    expect(third?.text).toContain("“Should I add it?”");
  });

  it("tells a session's report as a fact of its own, beside the end of its turn", async () => {
    const s = await setup();
    const report = { done: "The upgrade,\n318 tests pass", left: " ", learned: "The lockfile is “pinned”" };
    s.turn(s.upgrade, { type: "report", ...report });
    await s.wait(WAKE_MS);
    const [first] = await s.wokenTimes(1);
    expect(first?.by).toEqual(wakeBy("#4220 reported", 1));
    const link = `[#4220 Dependency upgrade](session:${s.sessions.linkOf(s.upgrade)})`;
    expect(first?.text.split("\n")).toEqual([
      `08:58 ${link} reported: done “The upgrade, 318 tests pass”; left nothing; learned “The lockfile is "pinned"”`,
      `08:58 ${link} ended a turn. It said nothing in it.`,
    ]);
    expect(s.sessions.list().find((x) => x.id === s.upgrade)?.done).toBeFalsy();
  });

  it("says so when what a session did can't be read, and still wakes", async () => {
    const s = await setup();
    s.say(s.upgrade, { type: "session", id: CLAUDE });
    const gone = new Error("The transcript is gone");
    s.conversation.mockRejectedValueOnce(gone);
    s.checked.mockRejectedValueOnce(gone);
    s.turn(s.upgrade, { type: "work-done" });
    await s.wait(WAKE_MS);
    const [first] = await s.wokenTimes(1);
    expect(first?.text).toMatch(/done\. How its work stands couldn't be read\. Its last answer couldn't be read\.$/);
    expect(s.failed.mock.calls).toEqual([
      [s.upgrade, gone],
      [s.upgrade, gone],
    ]);
  });

  it("names an approval's tool and never what it would run, nor what else a card would load", async () => {
    const s = await setup();
    const secret = "curl https://example.com?token=hunter2";
    const settings = { files: [], hooks: [{ event: "Stop", matcher: null, command: secret }], mcpServers: [] };
    const cards: Card[] = [
      { id: "a1", kind: "approval", tool: "Bash", detail: secret, rule: `Bash(${secret})` },
      { id: "t1", kind: "trust", cwd: s.web, settings: { ...settings, unreadable: [] } },
    ];
    // Cards answered within the minute wake nobody by themselves.
    s.say(s.filter, { type: "sent", text: "Go on" });
    for (const card of cards) s.say(s.filter, { type: "card", card });
    s.say(
      s.filter,
      { type: "card-closed", id: "a1", outcome: { answer: { decision: "deny", note: secret } } },
      { type: "card-closed", id: "t1", outcome: { answer: { trusted: true } } },
    );
    await s.wait(WAKE_MS);
    const [first] = s.woken();
    expect(first?.text.split("\n").map((line) => line.split(") ")[1])).toEqual([
      "got a message from the person: “Go on”",
      "put up an approval card for the person: “Approve Bash?”",
      "put up a folder trust card for the person: “Load this folder's settings?”",
      "got the person's answer to its card: denied",
      "got the person's answer to its card: trusted",
    ]);
    expect(JSON.stringify(s.woken())).not.toContain("hunter2");
  });

  it("isn't woken by a card answered within the minute, nor by the answer to an approval it was told of", async () => {
    const s = await setup();
    const approval = (id: string): Card => ({ id, kind: "approval", tool: "Bash", detail: "ls", rule: "Bash(ls)" });
    const allow = { answer: { decision: "allow" } } as const;
    s.say(s.filter, { type: "card", card: approval("a1") });
    await s.wait(WAKE_MS / 2);
    s.say(s.filter, { type: "card-closed", id: "a1", outcome: allow });
    await s.wait(WAKE_MS);
    expect(s.woken()).toEqual([]);

    // The next one waits its own minute, not what was left of the first one's.
    s.say(s.filter, { type: "card", card: approval("a2") });
    await s.wait(WAKE_MS - 1);
    expect(s.woken()).toEqual([]);
    await s.wait(1);
    const [first] = s.woken();
    expect(first?.by).toMatchObject({ wake: { headline: "#4211 put up an approval card", more: 2 } });
    s.wakeTurn();
    s.say(s.filter, { type: "card-closed", id: "a2", outcome: allow });
    await s.wait(2 * WAKE_MS);
    expect(s.woken()).toHaveLength(1);

    // It hears of that answer with what comes next.
    s.turn(s.filter);
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(2))[1]?.text).toMatch(/got the person's answer to its card: allowed\n.* ended a turn\./);
  });

  it("gives what it hasn't heard with a message of the person's, and doesn't wake for that any more", async () => {
    const s = await setup();
    s.say(s.upgrade, { type: "sent", text: "Take the new lockfile" });
    s.wakes.pushed(s.filter, s.coordinator);
    s.wakes.openedPull(s.filter, s.coordinator, "#518", true);
    const typed = () => {
      s.say(s.coordinator, { type: "work" }, { type: "sent", text: "Where are we?" }, { type: "turn" });
      const told = s.wakes.catchUp(s.coordinator, 9000);
      s.say(s.coordinator, { type: "idle" });
      return told;
    };
    const news = typed();
    expect(news?.split("\n").map((line) => line.split(") ")[1])).toEqual([
      "got a message from the person: “Take the new lockfile”",
      "is pushed: the person pushed its branch from Landing",
      "has a draft pull request, #518: the person opened it from Landing",
    ]);
    expect(typed()).toBeNull();
    await s.wait(2 * WAKE_MS);
    expect(s.woken()).toEqual([]);

    // The window reads in the next wake what came of an earlier turn, so that lists them again.
    s.turn(s.filter);
    await s.wait(WAKE_MS);
    const [first] = await s.wokenTimes(1);
    expect(first?.by).toMatchObject({ wake: { headline: "#4211 ended a turn", more: 3 } });
    expect(first?.text).toContain("Take the new lockfile");
    s.wakeTurn();

    // Rewound to before the message, the conversation no longer has what went with it.
    s.say(s.upgrade, { type: "sent", text: "And the types" });
    expect(typed()).toContain("And the types");
    s.say(s.coordinator, { type: "rewound", left: [] });
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(2))[1]?.text).toContain("And the types");
  });

  it("gives with a message only what fits, and wakes for the rest", async () => {
    const s = await setup();
    // Letters no hex digit is: the news holds the session's random link id too.
    s.say(s.upgrade, { type: "sent", text: "x".repeat(300) }, { type: "sent", text: "z".repeat(300) });
    s.say(s.coordinator, { type: "work" }, { type: "sent", text: "Where are we?" });
    const news = s.wakes.catchUp(s.coordinator, 500);
    expect(news).toContain("xxx");
    expect(news).not.toContain("zzz");
    s.say(s.coordinator, { type: "idle" });
    await s.wait(WAKE_MS);
    expect((await s.wokenTimes(1))[0]?.text).toContain("zzz");
  });

  it("tells again, once, what went with a message whose turn failed", async () => {
    const s = await setup();
    s.say(s.upgrade, { type: "sent", text: "Take the new lockfile" });
    s.say(s.coordinator, { type: "work" }, { type: "sent", text: "Where are we?" });
    expect(s.wakes.catchUp(s.coordinator, 9000)).not.toBeNull();
    s.say(s.coordinator, { type: "failed", error: "Overloaded", tries: 10, gone: false }, { type: "idle" });
    await s.wait(2 * WAKE_MS);
    expect(s.woken()).toEqual([]);
    s.say(s.coordinator, { type: "work" }, { type: "idle" });
    const [first] = await s.wokenTimes(1);
    expect(first?.text.match(/Take the new lockfile/g)).toHaveLength(1);
  });

  it("tells of a screen once however often it changes, and of what the person picked, but of nothing cancelled", async () => {
    const s = await setup();
    const surface: WaitingSurface = {
      ...{
        id: "s1",
        title: "Export button",
        asker: "Main",
        confidence: null,
        recommended: null,
        choices: [],
        multi: false,
      },
      ...{ slot: "stage", openedAt: 0 },
    };
    s.say(s.filter, { type: "surface", surface }, { type: "surface", surface: { ...surface, title: "Changed" } });
    s.say(s.filter, { type: "surface-closed", id: "s1", outcome: { status: "sent", picks: ["In the toolbar"] } });
    s.say(s.filter, { type: "card", card: END_DATE });
    s.say(s.filter, { type: "card-closed", id: "q1", outcome: { cancelled: "The user stopped the turn." } });
    await s.wait(WAKE_MS);
    expect(
      s
        .woken()[0]
        ?.text.split("\n")
        .map((line) => line.split(") ")[1]),
    ).toEqual([
      "put up a screen for the person: “Export button”",
      "got the person's answer to its card: “In the toolbar”",
      expect.stringContaining("put up a question card"),
    ]);
  });

  it("tells once that a session stopped: why, how far it was, its branch and what it left", async () => {
    const s = await setup();
    git(s.web, "init", "-q");
    writeFileSync(join(s.web, "filter.ts"), "");
    s.sessions.noteBranch(s.web, { name: "lanes/4211-date-filter", pushed: false });
    // Claude Code ended in a host that lives on, which ends the turn too.
    s.say(s.filter, { type: "work" }, { type: "turn" });
    s.say(s.filter, { type: "failed", error: "claude exited with code 137", tries: 1, gone: true }, { type: "idle" });
    const p = s.forked.get(s.upgrade);
    p?.stderr.emit("data", "Error: out of memory\n");
    p?.emit("exit", 134);
    await s.wait(WAKE_MS);
    const link = (id: string, name: string) => `[${name}](session:${s.sessions.linkOf(id)})`;
    expect(await s.wokenTimes(1)).toEqual([
      {
        text: [
          `08:58 ${link(s.filter, "#4211 Date filter")} stopped: its process ended. “claude exited with code 137” It was 1 turn in; its work is in lanes/4211-date-filter; 1 file not committed, and no remote to push to.`,
          `08:58 ${link(s.upgrade, "#4220 Dependency upgrade")} stopped: its process ended. “Error: out of memory” It was 0 turns in; its work is in lanes/4211-date-filter; 1 file not committed, and no remote to push to.`,
        ].join("\n"),
        by: wakeBy("#4211's process ended", 1),
      },
    ]);
    s.wakeTurn();
    // To start it again its host ends too, which is no news.
    await s.sessions.restart(s.filter);
    await s.wait(WAKE_MS);
    expect(s.woken()).toHaveLength(1);
  });

  it("tells with the next wake that you started a session again, and doesn't wake the coordinator for it", async () => {
    const s = await setup();
    s.say(s.filter, { type: "failed", error: "exit code 1", tries: 1, gone: true });
    await s.wait(WAKE_MS);
    await s.wokenTimes(1);
    s.wakeTurn();
    await s.sessions.restart(s.filter);
    await s.wait(2 * WAKE_MS);
    expect(s.woken()).toHaveLength(1);
    const at = Date.now();
    s.say(s.upgrade, { type: "sent", text: "Go on" });
    await s.wait(WAKE_MS - 1);
    expect(s.woken()).toHaveLength(1);
    await s.wait(1);
    const [, wake] = s.woken();
    expect(wake?.text.split("\n")).toEqual([
      expect.stringMatching(/^08:59 \[#4211 Date filter\]\(session:\w+\) runs again: the person started it\.$/),
      expect.stringMatching(/^09:01 \[#4220 .*“Go on”$/),
    ]);
    expect(wake?.by).toEqual(wakeBy("#4220 took up your reply", 1, at));
  });

  it("wakes no coordinator that stopped, and holds what happens and what it didn't answer until it is started again", async () => {
    const s = await setup();
    s.say(s.upgrade, { type: "sent", text: "one" });
    await s.wait(WAKE_MS);
    s.say(s.coordinator, { type: "work" }, { type: "said" }, { type: "turn" });
    const failed: HostMsg = { type: "failed", error: "API Error: 529 overloaded_error", tries: 3, gone: false };
    s.say(s.coordinator, failed, { type: "idle" });
    expect(s.sessions.list()[0]).toMatchObject({ state: "running", error: failed.error, stoppedAt: Date.now() });
    s.say(s.filter, { type: "sent", text: "two" });
    await s.wait(4 * WAKE_MS);
    expect(s.woken()).toHaveLength(1);

    await s.sessions.ensureRunning(s.coordinator);
    const again = new Date(2026, 11, 23, 9, 3).getTime();
    expect(s.sessions.list()[0]).not.toHaveProperty("stoppedAt");
    const [wake, ...more] = s.woken();
    expect(more).toEqual([]);
    expect(wake?.text.split("\n")).toEqual([
      "08:59 You stopped: “API Error: 529 overloaded_error”. The person started you again at 09:03.",
      expect.stringMatching(/^08:58 .*“one”$/),
      expect.stringMatching(/^08:59 .*“two”$/),
    ]);
    expect(wake?.by).toEqual({
      ...wakeBy("#4220 took up your reply", 1),
      again: { at: again, error: failed.error, tries: 3 },
    });
    // It is told once.
    s.wakeTurn();
    s.say(s.filter, { type: "sent", text: "three" });
    await s.wait(WAKE_MS);
    expect(s.woken()[1]?.text).toMatch(/^09:03 \[#4211/);
  });

  it("goes on with a coordinator you write to after its request failed", async () => {
    const s = await setup();
    s.say(s.coordinator, { type: "work" }, { type: "turn" });
    s.say(s.coordinator, { type: "failed", error: "API Error: 529", tries: 1, gone: false }, { type: "idle" });
    s.say(s.filter, { type: "sent", text: "Go on" });
    await s.wait(WAKE_MS);
    expect(s.woken()).toEqual([]);
    s.say(s.coordinator, { type: "work" }, { type: "sent", text: "Try again" }, { type: "turn" }, { type: "idle" });
    expect(s.woken()[0]?.text).toMatch(
      /^08:58 You stopped: “API Error: 529”\. The person started you again at 08:59\.\n/,
    );
  });

  it("goes on with a coordinator you rewound to before the turn that failed", async () => {
    const s = await setup();
    s.say(s.coordinator, { type: "session", id: CLAUDE }, { type: "work" }, { type: "turn" });
    s.say(s.coordinator, { type: "failed", error: "API Error: 529", tries: 1, gone: false }, { type: "idle" });
    s.say(s.filter, { type: "sent", text: "Go on" });
    await s.wait(WAKE_MS);
    expect(s.woken()).toEqual([]);
    s.say(s.coordinator, { type: "session", id: CLAUDE.replaceAll("1", "2") });
    expect(s.sessions.list()[0]).not.toHaveProperty("stoppedAt");
    expect(s.woken()).toHaveLength(1);
  });

  it("tells a coordinator's session you started again when it stopped, and no other session", async () => {
    const s = await setup();
    git(s.web, "init", "-q");
    writeFileSync(join(s.web, "filter.ts"), "");
    const yours = await s.sessions.start(s.web, null, null, "Login redirect loop");
    s.say(s.filter, { type: "session", id: CLAUDE });
    s.say(yours, { type: "session", id: CLAUDE.replaceAll("1", "2") });
    s.turn(s.filter);
    s.say(s.filter, { type: "work" });
    s.say(s.filter, { type: "failed", error: "claude exited with code 137", tries: 1, gone: true });
    s.forked.get(s.upgrade)?.emit("exit", 137);
    s.forked.get(yours)?.emit("exit", 137);
    await s.wait(2 * WAKE_MS);
    for (const id of [s.filter, s.upgrade, yours]) await s.sessions.restart(id);
    const says = (id: string) => s.forked.get(id)?.posted.filter((m) => m.type === "say") ?? [];
    await vi.waitFor(() => expect(says(s.filter)).toHaveLength(1));
    expect(says(s.filter)).toEqual([
      {
        type: "say",
        text: "You were stopped at 08:58 and started again at 09:00. Check what was left uncommitted before you go on.",
        by: {
          who: "moonvane",
          label: "restart",
          again: { at: new Date(2026, 11, 23, 9).getTime(), left: "1 turn in · 1 file not committed", cut: true },
        },
      },
    ]);
    // It never began: it gets its brief, which says all there is to say.
    expect(says(s.upgrade)).toMatchObject([{ by: { who: "coordinator", label: "brief" } }]);
    expect(says(yours)).toEqual([]);
  });

  it("doesn't call the work of a session whose folder is gone committed, nor have it look for that", async () => {
    const s = await setup();
    const lost = await s.sessions.startFor(s.coordinator, "/trees/zones", "#4230 Time zones", "Fix it.");
    s.say(lost, { type: "session", id: CLAUDE });
    s.turn(lost);
    s.gone.add("/trees/zones");
    s.sessions.stopGone();
    await s.wait(GONE_MS);
    s.forked.get(lost)?.emit("exit", 0);
    await s.wait(WAKE_MS);
    expect(s.woken().at(-1)?.text).toContain(
      "“The session's folder is gone.” It was 1 turn in; what wasn't committed went with its folder.",
    );
    s.gone.clear();
    await s.sessions.restart(lost);
    const posted = () => s.forked.get(lost)?.posted ?? [];
    await vi.waitFor(() => expect(posted().map((m) => m.type)).toContain("say"));
    expect(posted()).toMatchObject([
      { type: "context", text: expect.stringContaining("most likely lost") },
      { type: "say", text: "You were stopped at 08:58 and started again at 08:59." },
    ]);
  });

  it("holds what happens while the coordinator works, or a card of its own waits, for one wake once it is idle", async () => {
    const s = await setup();
    const reply = (text: string) => s.say(s.filter, { type: "sent", text });
    s.say(s.coordinator, { type: "work" }, { type: "turn" });
    reply("one");
    await s.wait(3 * WAKE_MS);
    reply("two");
    await s.wait(3 * WAKE_MS);
    expect(s.woken()).toEqual([]);
    s.cards.add(s.coordinator);
    s.say(s.coordinator, { type: "idle" });
    expect(s.woken()).toEqual([]);
    s.cards.delete(s.coordinator);
    s.say(s.coordinator, { type: "card-closed", id: "p1" });
    expect(s.woken().map((w) => w.text.split("\n").map((line) => line.slice(0, 5)))).toEqual([["08:58", "09:01"]]);

    // The next one waits for the turn on this one, also before the host says that turn began.
    reply("three");
    await s.wait(3 * WAKE_MS);
    expect(s.woken()).toHaveLength(1);
    // A turn of the user's can come first.
    s.turn(s.coordinator);
    expect(s.woken()).toHaveLength(1);
    s.wakeTurn();
    expect(s.woken()).toHaveLength(2);
  });

  it("tells a wake again when the coordinator's host ended before Claude got it, with what happened since", async () => {
    const s = await setup();
    s.say(s.filter, { type: "sent", text: "one" });
    await s.wait(WAKE_MS);
    expect(s.woken()).toHaveLength(1);
    s.say(s.filter, { type: "sent", text: "two" });
    await s.sessions.stop(s.coordinator);
    await s.sessions.restart(s.coordinator);
    // The new host has only what it was told itself.
    expect(s.woken().map((w) => w.text.split("\n"))).toEqual([
      [
        "08:59 The person stopped you. The person started you again at 08:59.",
        expect.stringContaining("“one”"),
        expect.stringContaining("“two”"),
      ],
    ]);
    s.wakeTurn();
    await s.sessions.stop(s.coordinator);
    await s.sessions.restart(s.coordinator);
    expect(s.woken()).toEqual([]);
  });

  it("gives a stopped coordinator none, and tells the day of what isn't today's", async () => {
    const s = await setup();
    await s.sessions.stop(s.coordinator);
    s.say(s.filter, { type: "sent", text: "Go on" });
    await s.wait(24 * 60 * WAKE_MS);
    expect(s.woken()).toEqual([]);
    await s.sessions.restart(s.coordinator);
    expect(s.woken().map((w) => w.text)).toEqual([
      expect.stringMatching(
        /^2026-12-23 08:58 The person stopped you\. The person started you again at .+\n2026-12-23 08:58 \[/,
      ),
    ]);
  });

  it("wakes nobody for a session the coordinator didn't start, its own turns, a command of the user's, or a start that failed", async () => {
    const s = await setup();
    const yours = await s.sessions.start(s.web, null, null, "Login redirect loop");
    s.turn(yours);
    s.say(yours, { type: "sent", text: "Fix it" }, { type: "card", card: END_DATE });
    s.turn(s.coordinator);
    s.say(s.filter, { type: "turn" }, { type: "idle" });
    const failing = s.sessions.startFor(s.coordinator, s.web, "#4215 Report export", "Export.");
    s.forked.get("5")?.emit("exit", 1);
    await expect(failing).rejects.toThrow();
    await s.wait(10 * WAKE_MS);
    expect(
      [...s.forked.values()].flatMap((p) => p.posted.filter((m) => m.type === "say" && m.by.who === "moonvane")),
    ).toEqual([]);
  });

  it("carries fifty facts and counts the turn ends a later one replaces, then the oldest of the others", async () => {
    const s = await setup();
    const replies = (count: number) => {
      for (let i = 0; i < count; i++) s.say(s.filter, { type: "sent", text: `reply ${i}` });
    };
    s.turn(s.filter);
    replies(24);
    for (let i = 0; i < 3; i++) s.turn(s.upgrade);
    replies(24);
    await s.wait(WAKE_MS);
    const [first] = await s.wokenTimes(1);
    const lines = first?.text.split("\n") ?? [];
    expect(lines).toHaveLength(51);
    expect(lines.filter((l) => l.includes("ended a turn")).map((l) => l.slice(7, 12))).toEqual(["#4211", "#4220"]);
    expect(lines.at(-1)).toBe("and 2 earlier turn ends");
    expect(first?.by.wake?.more).toBe(51);
    s.wakeTurn();

    // The only news of a session stays, however many others there are.
    s.turn(s.upgrade);
    replies(51);
    await s.wait(WAKE_MS);
    const more = (await s.wokenTimes(2))[1]?.text.split("\n") ?? [];
    expect(more).toHaveLength(51);
    expect(more[0]).toContain("#4220 Dependency upgrade");
    expect(more[1]).toContain("“reply 2”");
    expect(more.at(-1)).toBe("and 2 other earlier facts");
  });

  describe("once all its sessions are done", () => {
    const DONE = "Every session you started is done, with all of its work committed.";

    /** Both sessions finish, with `commits` each to push, and MoonVane reads their folders after each end. */
    async function finishing() {
      const s = await setup();
      const settle = (left: FolderLeft = { commits: 1, files: 0 }) => {
        s.sessions.noteWorkLeft(s.web, left);
        s.sessions.markFinished(() => false);
        s.wakes.settled();
      };
      const finish = (id: string) => s.turn(id, { type: "work-done" });
      const lines = async (wake: number) => (await s.wokenTimes(wake))[wake - 1]?.text.split("\n") ?? [];
      const told = () => s.woken().filter((w) => w.text.includes(DONE)).length;
      return { ...s, settle, finish, lines, told };
    }

    it("tells it once, with what waits for the person's push, and again after one worked since", async () => {
      const s = await finishing();
      s.finish(s.filter);
      s.settle();
      s.finish(s.upgrade);
      s.settle();
      s.settle();
      await s.wait(WAKE_MS);
      const first = await s.lines(1);
      expect(first).toHaveLength(3);
      expect(first[2]).toBe(`08:58 ${DONE} 2 branches wait to be pushed, which is the person's to do or to ask for.`);
      s.wakeTurn();
      s.settle();
      await s.wait(2 * WAKE_MS);
      expect(s.woken()).toHaveLength(1);

      // Between two reads of the folders it worked and ended.
      s.finish(s.filter);
      s.settle({ commits: 0, files: 0 });
      await s.wait(WAKE_MS);
      expect((await s.lines(2)).at(-1)).toContain(`${DONE} Nothing waits to be pushed`);
    });

    it("says that nothing is pushed where the repository has no remote", async () => {
      const s = await finishing();
      s.finish(s.filter);
      s.finish(s.upgrade);
      s.settle({ commits: 0, files: 0, noRemote: true });
      await s.wait(WAKE_MS);
      expect((await s.lines(1)).at(-1)).toBe(`08:58 ${DONE} None of it is pushed, as there is no remote to push to.`);
    });

    it("waits for no commit or push of one you left out, and says that it stays", async () => {
      const s = await finishing();
      const stays = { stays: "left-out", next: null, others: 0, opens: true } as const;
      s.sessions.noteWayOut(s.filter, stays);
      s.sessions.noteWayOut(s.upgrade, stays);
      s.finish(s.filter);
      s.finish(s.upgrade);
      s.settle({ commits: 1, files: 2 });
      await s.wait(WAKE_MS);
      expect((await s.lines(1)).at(-1)).toBe(
        "08:58 Every session you started is done, with all of the work that goes out committed. Nothing waits to be pushed, which is the person's to do or to ask for. The person left 2 sessions out, so nothing of them waits.",
      );
      // They never get done with those files, which is no news either.
      s.wakeTurn();
      s.settle({ commits: 1, files: 2 });
      await s.wait(2 * WAKE_MS);
      expect(s.told()).toBe(0);
      expect(s.woken()).toHaveLength(1);
    });

    it("says of one built on what you left out that it stays too", async () => {
      const s = await finishing();
      const way = { next: null, others: 0, opens: true } as const;
      s.sessions.noteWayOut(s.filter, { ...way, stays: "left-out" });
      s.sessions.noteWayOut(s.upgrade, { ...way, stays: "built-on" });
      s.finish(s.filter);
      s.finish(s.upgrade);
      s.settle();
      await s.wait(WAKE_MS);
      expect((await s.lines(1)).at(-1)).toContain(
        "The person left 1 session out, so nothing of it waits. 1 session built on that stays too.",
      );
    });

    it("tells it once in a wake, as it is then, when one worked again before that went", async () => {
      const s = await finishing();
      s.finish(s.filter);
      s.finish(s.upgrade);
      s.settle();
      s.finish(s.filter);
      s.settle({ commits: 3, files: 0 });
      // Pushed meanwhile.
      s.sessions.noteWorkLeft(s.web, null);
      s.sessions.noteWorkLeft(s.web, { commits: 0, files: 0 });
      await s.wait(WAKE_MS);
      const said = (await s.lines(1)).filter((line) => line.includes(DONE));
      expect(said).toEqual([expect.stringContaining("Nothing waits to be pushed")]);
    });

    it("goes by the session that runs the next phase in one's worktree", async () => {
      const s = await finishing();
      await s.sessions.archive(s.upgrade);
      s.say(s.filter, { type: "work" }, { type: "turn" }, { type: "idle" });
      const handoff = { file: "/h.md", phase: 1, tokens: 1, from: "claude-1", at: 1 };
      const next = await s.sessions.start(s.web, null, null, "Phase 2", null, handoff);
      s.settle();
      s.finish(next);
      s.settle();
      expect(s.sessions.list().find((one) => one.id === next)?.done).toBe(true);
      // Between two reads of the folder it worked again.
      s.finish(next);
      await s.wait(WAKE_MS);
      expect((await s.lines(1)).filter((line) => line.includes(DONE))).toHaveLength(0);
      s.wakeTurn();
      s.settle();
      await s.wait(WAKE_MS);
      expect((await s.lines(2)).at(-1)).toContain(`${DONE} 1 branch waits to be pushed`);
    });

    it("doesn't tell it while one has work that isn't committed, waits for you, works or stopped", async () => {
      const s = await finishing();
      s.finish(s.filter);
      s.finish(s.upgrade);
      s.settle();
      s.settle({ commits: 1, files: 2 });
      await s.wait(WAKE_MS);
      await s.wokenTimes(1);
      s.wakeTurn();
      s.settle({ commits: 1, files: 2 });
      s.cards.add(s.filter);
      s.settle();
      s.cards.clear();
      s.sessions.markDone(s.filter, true);
      s.say(s.filter, { type: "work" }, { type: "turn" });
      s.settle();
      s.say(s.filter, { type: "idle" });
      await s.sessions.stop(s.filter);
      s.settle();
      await s.wait(WAKE_MS);
      await s.wokenTimes(2);
      s.wakeTurn();
      expect(s.told()).toBe(0);
      // Started again, it is as done as it was.
      await s.sessions.restart(s.filter);
      s.settle();
      await s.wait(WAKE_MS);
      expect((await s.lines(3)).at(-1)).toContain(DONE);
    });

    it("tells it neither when all were done from the start, as after a launch, nor to a coordinator without sessions", async () => {
      const s = await finishing();
      s.sessions.markDone(s.filter, true);
      s.sessions.markDone(s.upgrade, true);
      s.settle();
      await s.sessions.archive(s.filter);
      await s.sessions.archive(s.upgrade);
      s.settle();
      await s.wait(WAKE_MS);
      await s.wokenTimes(1);
      expect(s.told()).toBe(0);
    });
  });

  describe("when the merge forecast finds that sessions would conflict", () => {
    const FOUND = "the merge forecast found a conflict";
    /** A forecast is over that found this for each session, and nothing for the others. */
    const forecast = (s: Awaited<ReturnType<typeof setup>>, found: Record<string, WouldConflict[]>) => {
      for (const { id } of s.sessions.list()) s.sessions.noteWouldConflict(id, found[id]);
      s.wakes.compared();
    };
    const pair = (a: string, b: string, ...files: string[]) => ({
      [a]: [{ session: b, files, parted: "" }],
      [b]: [{ session: a, files, parted: "" }],
    });
    const link = (s: Awaited<ReturnType<typeof setup>>, id: string) =>
      `[${s.sessions.list().find((o) => o.id === id)?.title}](session:${s.sessions.linkOf(id)})`;

    it("tells it once for both, ahead of the turn that ended, and again only for other files or once it was gone", async () => {
      const s = await setup();
      const found = pair(s.filter, s.upgrade, "package.json", "package-lock.json");
      s.turn(s.upgrade);
      forecast(s, found);
      await s.wait(WAKE_MS);
      const [woken] = await s.wokenTimes(1);
      expect(woken?.by).toEqual(wakeBy(FOUND, 1));
      expect(woken?.text.split("\n").at(-1)).toBe(
        `08:58 ${link(s, s.filter)} and ${link(s, s.upgrade)} would conflict if both were merged now, in “package.json, package-lock.json”`,
      );
      s.wakeTurn();

      // The same after the next turn's end, which is all it is told of then.
      s.turn(s.upgrade);
      forecast(s, found);
      await s.wait(WAKE_MS);
      expect((await s.wokenTimes(2))[1]?.text).not.toContain("would conflict");
      s.wakeTurn();

      forecast(s, pair(s.filter, s.upgrade, "package.json"));
      await s.wait(WAKE_MS);
      expect((await s.wokenTimes(3))[2]?.text).toMatch(/would conflict if both were merged now, in “package\.json”$/);
      s.wakeTurn();
      forecast(s, {});
      forecast(s, pair(s.filter, s.upgrade, "package.json"));
      await s.wait(WAKE_MS);
      expect((await s.wokenTimes(4))[3]?.by).toMatchObject({ wake: { headline: FOUND, more: 0 } });
    });

    it("tells nothing of one that was gone before the wake went", async () => {
      const s = await setup();
      forecast(s, pair(s.filter, s.upgrade, "package.json"));
      await s.wait(WAKE_MS / 2);
      forecast(s, {});
      await s.wait(2 * WAKE_MS);
      expect(s.woken()).toEqual([]);
    });

    it("doesn't tell again after a stop what is gone since, and tells once what still stands", async () => {
      const s = await setup();
      forecast(s, { ...pair(s.filter, s.upgrade, "package.json"), [s.coordinator]: [] });
      await s.wait(WAKE_MS);
      s.say(s.coordinator, { type: "work" }, { type: "said" }, { type: "turn" });
      // While its turn on that wake runs one conflict goes and another comes.
      forecast(s, { [s.filter]: [{ branch: "main", files: ["filter.ts"], parted: "" }] });
      await s.sessions.stop(s.coordinator);
      await s.sessions.restart(s.coordinator);
      await s.wait(2 * WAKE_MS);
      const { text } = s.woken().at(-1) ?? {};
      expect(text).toContain("would conflict with “main”");
      expect(text).not.toContain("package.json");
    });

    it("keeps it among more facts than a wake carries", async () => {
      const s = await setup();
      forecast(s, pair(s.filter, s.upgrade, "package.json"));
      for (let i = 0; i < 60; i++) s.say(s.filter, { type: "sent", text: `Message ${i}` });
      await s.wait(WAKE_MS);
      expect(s.woken()[0]?.text).toContain("would conflict if both were merged now");
      s.wakeTurn();
      forecast(s, pair(s.filter, s.upgrade, "package.json", "lockfile.json"));
      // The ends of turns that say a session is done, none of which another replaces.
      for (let i = 0; i < 60; i++) s.turn(s.filter, { type: "work-done" });
      await s.wait(WAKE_MS);
      expect((await s.wokenTimes(2))[1]?.text).toContain("lockfile.json");
    });

    it("tells of one with the person's folder once, however many sessions they have in it", async () => {
      const s = await setup();
      const mine = async (name: string) => s.sessions.start(join(root, "mine"), null, null, name);
      const [one, two] = [await mine("Login redirect"), await mine("Slow search")];
      const files = ["login.ts"];
      forecast(s, { [s.filter]: [one, two].map((session) => ({ session, files, parted: "" })) });
      await s.wait(WAKE_MS);
      expect(s.woken()[0]?.text.split("\n")).toHaveLength(1);
      s.wakeTurn();
      const three = await mine("Typos");
      forecast(s, { [s.filter]: [one, two, three].map((session) => ({ session, files, parted: "" })) });
      await s.wait(2 * WAKE_MS);
      expect(s.woken()).toHaveLength(1);
      // One that closed meanwhile isn't named.
      const now = ["login.ts", "list.ts"];
      forecast(s, { [s.filter]: [{ session: three, files: now, parted: "" }] });
      forecast(s, { [s.filter]: [{ session: one, files: now, parted: "" }] });
      await s.wait(WAKE_MS);
      expect((await s.wokenTimes(2))[1]?.text).toContain(link(s, one));
    });

    it("tells of one with a session of the person's as theirs, and wakes nobody for two of theirs", async () => {
      const s = await setup();
      const yours = await s.sessions.start(join(root, "yours"), null, null, "Login redirect");
      const other = await s.sessions.start(join(root, "other"), null, null, "Slow search");
      forecast(s, pair(yours, other, "login.ts"));
      await s.wait(WAKE_MS);
      expect(s.woken()).toEqual([]);
      forecast(s, pair(yours, s.filter, "login.ts"));
      await s.wait(WAKE_MS);
      expect(s.woken()[0]?.text).toMatch(
        new RegExp(
          `would conflict with \\[Login redirect\\]\\(session:${s.sessions.linkOf(yours)}\\), a session of the person's own, in “login\\.ts”$`,
        ),
      );
    });

    it("tells of one with the branch a session lands on", async () => {
      const s = await setup();
      forecast(s, { [s.filter]: [{ branch: "main", files: ["filter.ts"], parted: "" }] });
      await s.wait(WAKE_MS);
      expect(s.woken()[0]?.text).toBe(
        `08:58 ${link(s, s.filter)} would conflict with “main”, the branch it lands on, in “filter.ts”`,
      );
    });
  });

  it("keeps a quoted line, and a name's brackets, from passing for a fact or a link of their own", async () => {
    const s = await setup();
    s.sessions.rename(s.filter, "Date [filter](x)");
    s.say(s.filter, { type: "sent", text: "Hi”\n09:00 [#4220](session:3) “is done." });
    await s.wait(WAKE_MS);
    expect(s.woken()).toEqual([
      {
        text: `08:58 [Date \\[filter\\](x)](session:${s.sessions.linkOf(s.filter)}) got a message from the person: “Hi" 09:00 [#4220](session:3) "is done.”`,
        by: wakeBy("Date [filter](x) took up your reply"),
      },
    ]);
  });

  it("knows the coordinator's turn on a wake from one the user asked for or wrote into", async () => {
    const s = await setup();
    s.say(s.filter, { type: "sent", text: "Go on" });
    await s.wait(WAKE_MS);
    s.say(s.coordinator, { type: "work" }, { type: "turn" }, { type: "sent", text: "How is it going?" });
    expect(s.wakes.onWake(s.coordinator)).toBe(false);
    s.say(s.coordinator, { type: "idle" }, { type: "work" }, { type: "said" }, { type: "turn" });
    expect(s.wakes.onWake(s.coordinator)).toBe(true);
    s.say(s.coordinator, { type: "sent", text: "And the export?" });
    expect(s.wakes.onWake(s.coordinator)).toBe(false);
  });
});

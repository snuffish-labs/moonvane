// A coordinator's session that runs its work in phases (plan CP3), with the real sessions, worktrees and plan runs.

import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostMsg, MainMsg, ProposalCard } from "@moonvane/core/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { Notes } from "../../../src/main/coordinator/notes.js";
import { Pictures } from "../../../src/main/coordinator/pictures.js";
import { WAKE_MS, Wakes } from "../../../src/main/coordinator/wakes.js";
import { Words } from "../../../src/main/coordinator/words.js";
import { Worktrees, worktreeOf } from "../../../src/main/coordinator/worktrees.js";
import { Plans } from "../../../src/main/plans/plans.js";
import { SavedPlans } from "../../../src/main/plans/saved-plans.js";
import { type OpenSession, type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";
import { workLeftIn } from "../../../src/main/sessions/work-left.js";

/** A session's host process, ready at once unless it ends first: only what crosses the process boundary is faked. */
class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = null;
  posted: MainMsg[] = [];
  constructor(fails: boolean) {
    super();
    queueMicrotask(() => (fails ? this.emit("exit", 1) : this.emit("message", { type: "ready" })));
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const EXPORT = {
  ...{ name: "#4215 Report export", brief: "Add a PDF export.\nTests pass.", branch: "lanes/4215-export" },
  owns: "reports/export",
  phases: [
    { name: "PDF service", steps: ["Make the PDF", "Test it"] },
    { name: "Export button", steps: ["Put Export in the toolbar"] },
  ],
};
const OUTLINE = {
  ...{ goal: "Export reports.", done: "The PDF service.", decisions: [], didntWork: [], next: [], readFirst: [] },
  questions: [],
};
const CHECKS = { branch: "lanes/4215-export", commit: "abc1234", tests: null, uncommitted: 0, pull: null, tokens: 100 };
const FILTER = { name: "#4211 Date filter", brief: "Fix it.", branch: "lanes/4211", owns: "reports/filters" };

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-phases-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  String(execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args]));

function repo(): string {
  const cwd = join(root, "shop-web");
  mkdirSync(cwd);
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "README.md"), "# shop-web\n");
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "First");
  return cwd;
}

const fails = (err: unknown) => {
  throw err;
};

/** MoonVane as it runs with `atATime` places for a coordinator's sessions. */
function setup(atATime = 3, phaseEnd: "auto" | "ask" | "off" = "auto") {
  const forked = new Map<string, FakeProcess>();
  let breaks = false;
  let handsOff = true;
  const worktrees = new Worktrees(join(root, "worktrees"));
  const saved = new SavedPlans({ folder: (cwd) => cwd, phaseEnd: () => "auto", hasRun: () => false });
  const sessions: Sessions = new Sessions(
    (_cwd, _start, id) => {
      const p = new FakeProcess(breaks);
      forked.set(id, p);
      return p;
    },
    {
      ...{ forked: () => {}, changed: () => {}, died: () => {} },
      // As main has it.
      message: (id, msg) => {
        if (msg.type === "turn") plans.turnStarted(id);
        wakes.heard(id, msg);
        if (msg.type === "idle") plans.turnEnded(id);
      },
      worktreeOf: (cwd) => worktreeOf(join(root, "worktrees"), cwd),
      // As main has it.
      async startPlan(id, cwd, { draft, commits, file: before }) {
        const file = before ?? (await saved.saveIn(cwd, draft));
        return { file, message: await plans.begin(id, file, cwd, commits) };
      },
    },
    {
      ...{ isTeammates: () => false, mayRead: () => true, reviewContext: () => null, branchOf: () => null },
      branchNews: async () => null,
    },
  );
  const plans: Plans = new Plans({
    ...{ file: join(root, "plans.json"), sessions: () => sessions, folder: (cwd) => cwd, phaseEnd: () => phaseEnd },
    ask: async (_request, parse) => {
      if (!handsOff) throw new Error("Claude is overloaded.");
      return parse({ type: "done", result: "", structuredOutput: OUTLINE });
    },
    ...{ check: async () => CHECKS, claudeProjects: join(root, "projects") },
    onPhaseLinked: (id) => wakes.phaseStarted(id),
    onNeedsChanged: (needs) => wakes.plansWait(needs),
    ...{ pickPlan: async () => null, yourPulls: () => null },
    ...{ onPlanChanged: () => {}, onPhaseDone: () => {}, onPhaseNext: () => {} },
    onRunError: fails,
    log: { error: (_what: string, err: unknown) => fails(err) } as never,
  });
  const coordinators: Coordinators = new Coordinators({
    ...{ sessions: () => sessions, planOf: (id) => plans.view(id), phaseEnd: () => "auto", worktrees },
    ...{ nameOf: (id) => sessions.list().find((s) => s.id === id)?.title ?? "", cardWaits: () => false },
    ...{ conversation: async () => [], thumbnail: (image) => image },
    pictures: new Pictures(join(root, "pictures"), fails),
    notes: new Notes(join(root, "notes"), () => undefined),
    words: new Words(join(root, "words.json"), fails, () => undefined),
    limits: () => ({
      ...{ sessions: atATime, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null },
    }),
    ...{ catchUp: () => null, tookBack: () => undefined, leftQueue: () => undefined, failed: () => undefined },
  });
  const wakes: Wakes = new Wakes({
    ...{ sessions: () => sessions, planOf: (id) => plans.view(id), afterPhase: (id) => plans.afterPhase(id) },
    ...{ nameOf: (id) => sessions.list().find((s) => s.id === id)?.title ?? "Export", cardWaits: () => false },
    ...{ conversation: async () => [], lastCalls: async () => [], checked: async () => null, workLeft: workLeftIn },
    words: { tookBack: () => [], noteBack: () => undefined },
    limits: () => ({ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null }),
    failed: (_id, err) => fails(err),
  });
  return {
    ...{ sessions, plans, wakes, coordinators, forked, breakNext: (on: boolean) => (breaks = on) },
    failHandoffs: () => (handsOff = false),
  };
}

/** A coordinator in a repository of its own, and what its host heard. */
async function coordinator(atATime?: number, phaseEnd?: "auto" | "ask" | "off") {
  const s = setup(atATime, phaseEnd);
  const web = repo();
  const id = await s.coordinators.start(web, { mode: "auto", model: "opus" });
  const heard = () => s.forked.get(id)?.posted ?? [];
  const card = () => heard().findLast((m) => m.type === "proposed")?.card as ProposalCard;
  const propose = (...wanted: object[]) =>
    s.coordinators.answer(id, 3, {
      tool: "start_sessions",
      sessions: wanted.map((w) => ({ ...w, folder: web })) as never,
    });
  const start = async (phases?: unknown) => {
    const briefs = card().sessions.map((one) => one.brief);
    expect(s.coordinators.startProposal(id, card().id, briefs, [], phases)).toBe(true);
    await vi.waitFor(() => expect(heard().at(-1)).toMatchObject({ type: "coordinated", ask: 3 }));
    return heard().at(-1);
  };
  const said = (session: string) => s.forked.get(session)?.posted.find((m) => m.type === "say")?.text ?? "";
  const say = (session: string, msg: HostMsg) => s.forked.get(session)?.emit("message", msg);
  /** A turn in which Claude finishes the phase `session` runs, and says so. */
  const endPhase = async (session: string, ...during: HostMsg[]) => {
    const claude = `11111111-1111-4111-8111-11111111111${session}`;
    mkdirSync(join(root, "projects", "-shop-web"), { recursive: true });
    writeFileSync(join(root, "projects", "-shop-web", `${claude}.jsonl`), "");
    say(session, { type: "session", id: claude });
    say(session, { type: "work" });
    say(session, { type: "turn" });
    const view = s.plans.view(session);
    const [before, own = ""] = readFileSync(view?.path ?? "", "utf8").split(new RegExp(`(?=## ${view?.current}\\.)`));
    const [phase = "", ...rest] = own.split(/(?=\n## )/);
    writeFileSync(view?.path ?? "", [before, phase.replaceAll("- [ ]", "- [x]"), ...rest].join(""));
    expect(await s.plans.calledDone(session)).toEqual({ ok: true, ended: true });
    for (const msg of during) say(session, msg);
    say(session, { type: "idle" });
    // Its checks read files of the test, which are gone once it ends.
    await vi.waitFor(() => expect(s.plans.phaseChecks(session)).not.toBeNull());
  };
  const woken = () => heard().flatMap((m) => (m.type === "say" ? [m.text] : []));
  return { ...s, web, id, heard, card, propose, start, said, say, endPhase, woken };
}

const folderOf = (sessions: Sessions, id: string) => sessions.list().find((s) => s.id === id)?.cwd ?? "";

describe("work a coordinator proposes in phases", () => {
  it("starts nothing before Start, then runs the first phase of the plan you left on the card", async () => {
    const c = await coordinator();
    await c.propose(EXPORT);
    expect(c.card()).toMatchObject({ phaseEnd: "auto", sessions: [{ phases: EXPORT.phases }] });
    expect(c.sessions.list()).toHaveLength(1);
    expect(existsSync(join(root, "worktrees"))).toBe(false);

    await c.start([
      [
        { name: "PDF", steps: ["Make the PDF"] },
        { name: "Button", steps: [] },
      ],
    ]);
    expect(c.plans.view("2")).toMatchObject({
      ...{ title: "#4215 Report export", current: 1, file: "docs/plans/4215-report-export.md" },
      phases: [
        { name: "PDF", done: false },
        { name: "Button", done: false },
      ],
    });
    const cwd = folderOf(c.sessions, "2");
    expect(readFileSync(join(cwd, "docs/plans/4215-report-export.md"), "utf8")).toBe(
      [
        "# #4215 Report export",
        "Goal: Add a PDF export. Tests pass. You own reports/export: change nothing else, and push nothing. Report when the last phase is done, or when you are stuck.",
        "## 1. PDF\n\n- [ ] Make the PDF",
        "## 2. Button\n\n- [ ] Button\n",
      ].join("\n\n"),
    );
    // The plan is MoonVane's, so it doesn't go out with the work.
    expect(git(cwd, "status", "--porcelain")).toBe("");
    expect(c.said("2")).toMatch(/^Add a PDF export\.\nTests pass\.\n\nYou own reports\/export: .* only the first\./);
    expect(c.said("2")).toMatch(
      /Do phase 1 of docs\/plans\/4215-report-export\.md: PDF\. Tick .*, commit this phase's own changes locally, then call phase_done\.$/,
    );
  });

  it("is an ordinary session without phases, beside one with them", async () => {
    const c = await coordinator();
    await c.propose(FILTER, { ...EXPORT, uncommitted: true });
    await c.start();
    expect(c.plans.view("2")).toBeNull();
    expect(c.said("2")).toMatch(/Report when you are done or stuck\.$/);
    expect(existsSync(join(folderOf(c.sessions, "2"), "docs"))).toBe(false);
    expect(c.plans.view("3")?.phases).toHaveLength(2);
    expect(c.said("3")).toContain("leave your changes uncommitted");
  });

  it("runs its first phase at its turn when it waited in the queue, also over a quit", async () => {
    const c = await coordinator(1);
    await c.propose(FILTER, EXPORT);
    await c.start();
    expect(c.sessions.list().at(-1)).toMatchObject({ state: "queued" });
    expect(c.plans.view("3")).toBeNull();
    const open = JSON.parse(JSON.stringify(c.sessions.open())) as OpenSession[];
    expect(open[2]?.plan).toEqual({
      ...{ commits: true, draft: { name: EXPORT.name, goal: expect.any(String), phases: EXPORT.phases } },
    });

    const again = setup(1);
    const back = await Promise.all(again.sessions.bringBack(open).map((one) => one.ready));
    again.sessions.markDone(back[1] ?? "", true);
    again.coordinators.follow(again.sessions.list());
    await vi.waitFor(() => expect(again.plans.view(back[2] ?? "")).toMatchObject({ current: 1 }));
    await vi.waitFor(() =>
      expect(again.forked.get(back[2] ?? "")?.posted.find((m) => m.type === "say")).toMatchObject({
        text: expect.stringContaining("Do phase 1 of docs/plans/4215-report-export.md: PDF service."),
      }),
    );
  });

  it("goes on with the same plan when its process ended before Claude got the brief", async () => {
    const c = await coordinator();
    await c.propose(EXPORT);
    c.breakNext(true);
    expect(await c.start()).toMatchObject({ value: { sessions: [{ error: expect.any(String) }] } });
    c.breakNext(false);
    await c.sessions.restart("2");
    expect(c.said("2")).toContain("Do phase 1 of docs/plans/4215-report-export.md: PDF service.");
    expect(existsSync(join(folderOf(c.sessions, "2"), "docs/plans/4215-report-export-2.md"))).toBe(false);
    // Once Claude has it, a restart goes on with the conversation.
    c.forked.get("2")?.emit("message", { type: "session", id: "11111111-1111-4111-8111-111111111111" });
    expect(c.sessions.open()[1]).not.toHaveProperty("plan");
  });

  it("says on its row why its plan can't be saved, and starts once it can", async () => {
    const c = await coordinator();
    writeFileSync(join(c.web, "docs"), "In the way.\n");
    git(c.web, "add", ".");
    git(c.web, "commit", "-q", "-m", "A file named docs");
    await c.propose(EXPORT);
    await c.start();
    const row = c.sessions.list().at(-1);
    expect(row).toMatchObject({ state: "stopped", error: expect.stringContaining("docs") });
    rmSync(join(row?.cwd ?? "", "docs"));
    await c.sessions.restart("2");
    expect(c.plans.view("2")).toMatchObject({ current: 1 });
  });

  it("has its next phase run in the mode and on the model you picked for the coordinator, or as you start it", async () => {
    const c = await coordinator();
    await c.propose(EXPORT);
    await c.start();
    await c.endPhase("2");
    await vi.waitFor(() => expect(c.plans.view("3")).toMatchObject({ current: 2 }));
    expect(c.sessions.open()[2]).toMatchObject({ mode: "auto", model: "opus", startedBy: 0 });
    // The handoff sheet says Default mode, so that is what it starts in.
    const { file } = c.sessions.list().at(-1)?.handoff ?? {};
    c.sessions.archive("3");
    await c.plans.startHandoff(file, null, null);
    expect(c.sessions.open().at(-1)).toMatchObject({ mode: null, model: null, startedBy: 0 });
  });

  it("starts nothing with one phase left on the card", async () => {
    const c = await coordinator();
    await c.propose(EXPORT);
    const [phase] = EXPORT.phases;
    expect(c.coordinators.startProposal(c.id, c.card().id, ["Do it."], [], [[phase]])).toBe(false);
    expect(c.sessions.list()).toHaveLength(1);
  });

  it("is refused with fewer than two phases, or with one that has steps and no name", async () => {
    const c = await coordinator();
    await c.propose({ ...EXPORT, phases: EXPORT.phases.slice(1) });
    expect(c.heard().at(-1)).toMatchObject({ error: expect.stringContaining("at least two phases") });
    await c.propose({ ...EXPORT, phases: [...EXPORT.phases, { name: " ", steps: ["Clean up"] }] });
    expect(c.heard().at(-1)).toMatchObject({ error: "#4215 Report export: Phase 3 has steps but no name." });
    expect(c.heard().some((m) => m.type === "proposed")).toBe(false);
  });
});

describe("what a coordinator hears of its plan", () => {
  beforeEach(() => {
    // Only what the wakes wait on: git and files run on.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"], now: new Date(2026, 11, 30, 14, 0) });
  });
  afterEach(() => vi.useRealTimers());
  const aMinute = () => vi.advanceTimersByTimeAsync(WAKE_MS);

  const PHASE_MESSAGE =
    "Phase 2 of Export. Go on from the handoff the last phase wrote: read docs/handoffs/x.md first.";

  it("isn't woken by a phase the next one follows by itself, and hears of both once the plan is done", async () => {
    const c = await coordinator();
    await c.propose(EXPORT);
    await c.start();
    await c.endPhase("2");
    await vi.waitFor(() => expect(c.plans.view("3")).toMatchObject({ current: 2 }));
    expect(c.sessions.list().at(-1)).toMatchObject({ startedBy: c.id });
    // The page sends the phase's own message, and Claude takes it up as yours.
    c.say("3", { type: "sent", text: PHASE_MESSAGE });
    await aMinute();
    expect(c.woken()).toEqual([]);

    await c.endPhase("3");
    await aMinute();
    await vi.waitFor(() => expect(c.woken()).toHaveLength(1));
    const lines = c.woken()[0]?.split("\n") ?? [];
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain(
      "ended a turn. That ended phase 1 of 2, “PDF service”. The next one starts by itself, in a new session.",
    );
    expect(lines[1]).toContain("is the session its plan goes on in: it runs phase 2 of 2, “Export button”.");
    expect(lines[2]).toContain("That ended phase 2 of 2, “Export button”. No phase of its plan is left.");
  });

  it("is woken once when the next phase couldn't start, with why, and not when you went on with it", async () => {
    const c = await coordinator();
    c.failHandoffs();
    await c.propose(EXPORT);
    await c.start();
    await c.endPhase("2");
    await vi.waitFor(() => expect(c.plans.needs()).toHaveLength(1));
    await aMinute();
    await vi.waitFor(() => expect(c.woken()).toHaveLength(1));
    expect(c.woken()[0]).toContain(
      "has a plan that waits for the person, at phase 1 of 2: “Couldn't start the next phase: Claude is overloaded.",
    );

    c.say(c.id, { type: "said" });
    c.say(c.id, { type: "idle" });
    c.plans.turnFailed("2", "Overloaded");
    c.say("2", { type: "turn" });
    await aMinute();
    expect(c.woken()).toHaveLength(1);
  });

  it.each(["ask", "off"] as const)("is woken once by a phase whose next one waits for you, on %s", async (phaseEnd) => {
    const c = await coordinator(3, phaseEnd);
    await c.propose(EXPORT);
    await c.start();
    await c.endPhase("2");
    await aMinute();
    await vi.waitFor(() => expect(c.woken()).toHaveLength(1));
    expect(c.woken()[0]).toContain("“PDF service”. The next one waits until the person starts it.");
    expect(c.woken()[0]?.split("\n")).toHaveLength(1);
    expect(c.plans.view("2")).toMatchObject({ waits: true });
  });

  it("is woken by what a session asks as its phase ends, also when the next one starts by itself", async () => {
    const c = await coordinator();
    await c.propose(EXPORT);
    await c.start();
    await c.endPhase("2", { type: "asked", asked: { question: "Archived reports too?", at: Date.now() } });
    // Its minute begins once what the turn left was read.
    await vi.waitFor(async () => {
      await aMinute();
      expect(c.woken()).toHaveLength(1);
    });
    expect(c.woken()[0]).toContain("“Archived reports too?”");
    // Until it has started, git still reads the worktree, which the test removes once it ends.
    await vi.waitFor(() => expect(c.plans.view("3")).toMatchObject({ current: 2 }));
  });

  it("isn't woken by a plan that waits since before MoonVane opened", async () => {
    const c = await coordinator(3, "ask");
    await c.propose(EXPORT);
    await c.start();
    const need = { sessionId: "2", plan: "Export", folder: "shop-web", phase: 1, phases: 2, at: 1 };
    c.wakes.plansWait([{ ...need, state: "stopped", message: "Phase 1 finished before MoonVane closed." }], true);
    await aMinute();
    expect(c.woken()).toEqual([]);
  });

  it("isn't told that all are done while a phase is left, though Claude said that its work is", async () => {
    const c = await coordinator(3, "off");
    await c.propose(EXPORT);
    await c.start();
    c.say("2", { type: "work" });
    c.say("2", { type: "idle" });
    c.sessions.markDone("2", true);
    c.wakes.settled();
    await aMinute();
    await vi.waitFor(() => expect(c.woken()).toHaveLength(1));
    expect(c.woken()[0]).not.toContain("Every session you started is done");
  });
});

// A coordinator's session that runs its work in phases (plan CP3), with the real sessions, worktrees and plan runs.

import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MainMsg, ProposalCard } from "@moonvane/core/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { Notes } from "../../../src/main/coordinator/notes.js";
import { Pictures } from "../../../src/main/coordinator/pictures.js";
import { Words } from "../../../src/main/coordinator/words.js";
import { Worktrees, worktreeOf } from "../../../src/main/coordinator/worktrees.js";
import { Plans } from "../../../src/main/plans/plans.js";
import { SavedPlans } from "../../../src/main/plans/saved-plans.js";
import { type OpenSession, type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";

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
function setup(atATime = 3) {
  const forked = new Map<string, FakeProcess>();
  let breaks = false;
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
    ...{ file: join(root, "plans.json"), sessions: () => sessions, folder: (cwd) => cwd, phaseEnd: () => "auto" },
    ...{ ask: () => Promise.reject(new Error("Nothing asks here")), pickPlan: async () => null, yourPulls: () => null },
    ...{ onPlanChanged: () => {}, onPhaseLinked: () => {}, onPhaseDone: () => {}, onPhaseNext: () => {} },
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
  return { sessions, plans, coordinators, forked, breakNext: (on: boolean) => (breaks = on) };
}

/** A coordinator in a repository of its own, and what its host heard. */
async function coordinator(atATime?: number) {
  const s = setup(atATime);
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
  return { ...s, web, id, heard, card, propose, start, said };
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

  it("has its next phase run in the mode and on the model you picked for the coordinator", async () => {
    const c = await coordinator();
    await c.propose(EXPORT);
    await c.start();
    const handoff = { file: "/h.md", phase: 1, tokens: 1, from: "claude-1", at: Date.now() };
    const cwd = folderOf(c.sessions, "2");
    await c.sessions.start(cwd, null, null, null, null, handoff);
    await c.sessions.start(cwd, "plan", null, null, "haiku", { ...handoff, at: Date.now() + 1 });
    expect(c.sessions.open().slice(2)).toMatchObject([
      { mode: "auto", model: "opus", startedBy: 0 },
      { mode: "plan", model: "haiku", startedBy: 0 },
    ]);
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

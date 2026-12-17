import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handoffMarkdown } from "@kladler/core";
import { describe, expect, it } from "vitest";
import { defaultPlanFile, PhasesDone, PlanRuns, type PlanView, runPlan } from "../src/plans.js";

const CLAUDE = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
const OTHER = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2c";
const THIRD = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2d";

const PLAN = `# Checkout rewrite

## 1. Payment API
- [x] Endpoints
- [x] Tests

## 2. Checkout screens
- [ ] Cart
- [ ] Pay

## 3. Ship it
- [ ] Release notes
`;

/** A project folder with `docs/plan.md`, and a profile folder for plans.json. */
function folders() {
  const root = mkdtempSync(join(tmpdir(), "plans-"));
  const cwd = join(root, "project");
  mkdirSync(join(cwd, "docs"), { recursive: true });
  const plan = join(cwd, "docs", "plan.md");
  writeFileSync(plan, PLAN);
  return { cwd, plan, profile: join(root, "plans.json") };
}

const fail = (err: unknown) => {
  throw err;
};

describe("plan runs", () => {
  it("picks docs/plan.md, else plan.md, else asks", async () => {
    const { cwd, plan } = folders();
    expect(await defaultPlanFile(cwd)).toBe(plan);
    const bare = mkdtempSync(join(tmpdir(), "plans-bare-"));
    expect(await defaultPlanFile(bare)).toBeNull();
    writeFileSync(join(bare, "plan.md"), PLAN);
    expect(await defaultPlanFile(bare)).toBe(join(bare, "plan.md"));
  });

  it("starts at the first phase not done, naming it in the first message", async () => {
    const { cwd, plan, profile } = folders();
    const runs = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    expect(await runs.next(plan, cwd)).toEqual({
      phase: 2,
      message:
        "Do phase 2 of docs/plan.md: Checkout screens. Tick its checkboxes in the file as you finish them, then call phase_done.",
    });
  });

  it("brings a run back after a restart, by the Claude Code session that ran the phase", async () => {
    const { cwd, plan, profile } = folders();
    const before = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await before.link("1", plan, cwd, 2);
    // The Claude Code session comes with the session's first turn.
    await before.sync([{ id: "1", claude: null }]);
    await before.sync([{ id: "1", claude: CLAUDE }]);
    await before.sync([]);

    const after = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await after.load();
    await after.sync([{ id: "4", claude: CLAUDE }]);
    expect(after.view("4")).toEqual({
      file: join("docs", "plan.md"),
      path: plan,
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Payment API", done: true },
        { number: 2, name: "Checkout screens", done: false },
        { number: 3, name: "Ship it", done: false },
      ],
      current: 2,
      handoffs: [],
      error: null,
    });
    await after.sync([]);
  });

  it("keeps each phase's handoff across a launch, and runs the next phase from it", async () => {
    const { cwd, plan, profile } = folders();
    const handoff = join(cwd, "docs", "handoffs", "checkout-rewrite", "1-to-2.md");
    const before = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await before.link("1", plan, cwd, 2);
    await before.handedOff("2", CLAUDE, handoff, 1);
    await before.sync([{ id: "1", claude: CLAUDE }]);
    // Claude says phase 2 is done before its boxes are ticked, then writes the handoff; that it ended is kept across
    // the launch.
    before.calledDone("1");
    await before.handedOff("1", CLAUDE, handoff, 612_000);
    expect(before.view("1")?.handoffs).toEqual([{ number: 2, file: handoff, tokens: 612_000 }]);
    await before.sync([]);

    const after = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await after.load();
    expect(after.isHandoff(handoff)).toBe(true);
    expect(after.isHandoff(plan)).toBe(false);
    expect(await after.after(OTHER)).toBeNull();
    // Phase 2's boxes aren't ticked, but it ended before its handoff: the next session runs phase 3.
    const next = await after.after(CLAUDE);
    expect(next).toEqual({
      file: plan,
      cwd,
      phase: 3,
      message:
        "Do phase 3 of docs/plan.md: Ship it. Tick its checkboxes in the file as you finish them, then call phase_done.",
    });
    await after.link("5", plan, cwd, 3);
    expect(after.view("5")).toMatchObject({ current: 3, handoffs: [{ number: 2, file: handoff, tokens: 612_000 }] });
    await after.sync([]);
  });

  it("forgets a phase that Stop ended, across a launch, and puts back the mid-phase record it took over", async () => {
    const { cwd, plan, profile } = folders();
    const handoff = join(cwd, "docs", "handoffs", "checkout-rewrite", "2-to-3.md");
    const runs = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    const sessionsOf = async (runs: PlanRuns) =>
      (await runs.past(async () => null))[0]?.ran.map((r) => [r.number, r.session]);
    await runs.link("1", plan, cwd, 2);
    await runs.sync([{ id: "1", claude: CLAUDE }]);
    await runs.handedOff("1", CLAUDE, handoff, 400_000);
    // Phase 2's handoff was written mid-phase, so the session started from it goes on with phase 2.
    await runs.link("2", plan, cwd, 2);
    await runs.sync([
      { id: "1", claude: CLAUDE },
      { id: "2", claude: OTHER },
    ]);
    expect(await sessionsOf(runs)).toEqual([[2, OTHER]]);
    // The writer is still open: later syncs, whatever their order, leave the phase with the session that took it over.
    await runs.sync([
      { id: "2", claude: OTHER },
      { id: "1", claude: CLAUDE },
    ]);
    expect(await sessionsOf(runs)).toEqual([[2, OTHER]]);
    await runs.stop("2", async () => {});
    expect(await sessionsOf(runs)).toEqual([[2, CLAUDE]]);
    expect(runs.isHandoff(handoff)).toBe(true);
    // Once phase 2 ended, the next session runs phase 3; Stop forgets it, and the plan's record ends at phase 2 again.
    runs.calledDone("1");
    await runs.link("3", plan, cwd, 3);
    await runs.sync([
      { id: "1", claude: CLAUDE },
      { id: "3", claude: THIRD },
    ]);
    expect(await sessionsOf(runs)).toEqual([
      [2, CLAUDE],
      [3, THIRD],
    ]);
    // A session that couldn't be ended keeps its phase.
    await expect(
      runs.stop("3", async () => {
        throw new Error("It didn't stop");
      }),
    ).rejects.toThrow("It didn't stop");
    expect(runs.view("3")).toMatchObject({ current: 3 });
    await runs.stop("3", async () => {});
    expect(runs.view("3")).toBeNull();
    await runs.sync([{ id: "1", claude: CLAUDE }]);

    const after = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await after.load();
    expect(await sessionsOf(after)).toEqual([[2, CLAUDE]]);
    expect(await after.after(THIRD)).toBeNull();
    await runs.sync([]);
  });

  it("sends a session's plan once it is linked, for a page that asked before", async () => {
    const { cwd, plan, profile } = folders();
    const sent: [string, number][] = [];
    const runs = new PlanRuns(
      profile,
      (id, view) => sent.push([id, view.current]),
      fail,
      () => {},
    );
    expect(runs.view("1")).toBeNull();
    await runs.link("1", plan, cwd, 2);
    expect(sent).toEqual([["1", 2]]);
    await runs.sync([]);
  });

  it("follows edits to the plan file", async () => {
    const { cwd, plan, profile } = folders();
    let changed: (view: PlanView) => void = () => {};
    const runs = new PlanRuns(
      profile,
      (id, view) => id === "1" && changed(view),
      fail,
      () => {},
    );
    await runs.link("1", plan, cwd, 2);
    const next = new Promise<PlanView>((resolve) => {
      changed = (view) => view.phases[1]?.done && resolve(view);
    });
    writeFileSync(plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
    expect((await next).phases.map((p) => p.done)).toEqual([true, true, false]);
    await runs.sync([]);
  });

  it("says why the plan file can't be read, keeping the phases it read last", async () => {
    const { cwd, plan, profile } = folders();
    let changed: (view: PlanView) => void = () => {};
    const runs = new PlanRuns(
      profile,
      (_id, view) => changed(view),
      fail,
      () => {},
    );
    await runs.link("1", plan, cwd, 2);
    const next = new Promise<PlanView>((resolve) => {
      changed = (view) => view.error && resolve(view);
    });
    writeFileSync(plan, "# Just notes\n");
    const view = await next;
    expect(view.error).toMatch(/no phases/);
    expect(view.phases).toHaveLength(3);
    await runs.sync([]);
  });

  it("tells once when an edit ticks a session's phase, not for a phase done before", async () => {
    const { cwd, plan, profile } = folders();
    const told: [string, number][] = [];
    let edited: () => void = () => {};
    const runs = new PlanRuns(
      profile,
      () => edited(),
      fail,
      (id, phase) => told.push([id, phase]),
    );
    await runs.link("1", plan, cwd, 2);
    await runs.link("2", plan, cwd, 1);
    const edit = async (text: string) => {
      const seen = new Promise<void>((resolve) => {
        edited = resolve;
      });
      writeFileSync(plan, text);
      await seen;
    };
    const ticked = PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay");
    await edit(ticked);
    await edit(PLAN);
    await edit(ticked);
    await edit(`${ticked}\nNotes.\n`);
    expect(told).toEqual([["1", 2]]);
    await runs.sync([]);
  });

  it("tells once for phase_done and a tick together, and again for a tick after a call that came too early", async () => {
    const { cwd, plan, profile } = folders();
    const told: [string, number][] = [];
    let edited: () => void = () => {};
    const runs = new PlanRuns(
      profile,
      () => edited(),
      fail,
      (id, phase) => told.push([id, phase]),
    );
    await runs.link("1", plan, cwd, 2);
    await runs.link("2", plan, cwd, 1);
    expect(runs.calledDone("3")).toBe(false);
    expect(runs.calledDone("1")).toBe(true);
    const seen = new Promise<void>((resolve) => {
      edited = resolve;
    });
    writeFileSync(plan, PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
    await seen;
    runs.calledDone("1");
    runs.calledDone("2");
    runs.calledDone("2");
    expect(told).toEqual([
      ["1", 2],
      ["1", 2],
      ["2", 1],
    ]);
    await runs.sync([]);
  });

  it("tells when the edit before the tick read the phase as missing, as a half-written file does", async () => {
    const { cwd, plan, profile } = folders();
    const told: [string, number][] = [];
    let edited: () => void = () => {};
    const runs = new PlanRuns(
      profile,
      () => edited(),
      fail,
      (id, phase) => told.push([id, phase]),
    );
    await runs.link("1", plan, cwd, 2);
    const edit = async (text: string) => {
      const seen = new Promise<void>((resolve) => {
        edited = resolve;
      });
      writeFileSync(plan, text);
      await seen;
    };
    await edit(PLAN.slice(0, PLAN.indexOf("## 2.")));
    await edit(PLAN.replace("[ ] Cart", "[x] Cart").replace("[ ] Pay", "[x] Pay"));
    expect(told).toEqual([["1", 2]]);
    await runs.sync([]);
  });

  it("lists past runs for History, newest first, each phase that ran with its session and tokens", async () => {
    const { cwd, plan, profile } = folders();
    const other = join(cwd, "plan.md");
    writeFileSync(other, PLAN);
    const runs = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await runs.link("1", plan, cwd, 2);
    await runs.sync([{ id: "1", claude: CLAUDE }]);
    await runs.link("2", plan, cwd, 1);
    await runs.sync([
      { id: "1", claude: CLAUDE },
      { id: "2", claude: OTHER },
    ]);
    await runs.link("3", other, cwd, 1);
    await runs.sync([
      { id: "1", claude: CLAUDE },
      { id: "2", claude: OTHER },
      { id: "3", claude: THIRD },
    ]);
    writeFileSync(other, "# Just notes\n");
    const tokens: Record<string, number> = { [CLAUDE]: 612_000, [OTHER]: 318_000 };
    const past = await runs.past(async (session) => {
      if (session === THIRD) throw new Error("No transcript for that session");
      return tokens[session] ?? null;
    });
    expect(past.map((p) => [p.file, p.title, p.phases, p.error !== null])).toEqual([
      ["plan.md", null, 1, true],
      [join("docs", "plan.md"), "Checkout rewrite", 3, false],
    ]);
    expect(past[0]?.ran).toEqual([
      {
        number: 1,
        name: null,
        session: THIRD,
        tokens: null,
        tokensError: "No transcript for that session",
        handoff: null,
      },
    ]);
    expect(past[1]?.ran).toEqual([
      { number: 1, name: "Payment API", session: OTHER, tokens: 318_000, tokensError: null, handoff: null },
      { number: 2, name: "Checkout screens", session: CLAUDE, tokens: 612_000, tokensError: null, handoff: null },
    ]);
    await runs.sync([]);
  });

  it("lists each phase's handoff for History, read from its file, or why it can't be read", async () => {
    const { cwd, plan, profile } = folders();
    const runs = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    const outline = {
      goal: "Ship checkout",
      done: "Payments",
      decisions: ["Keys made in the client"],
      didntWork: [],
      next: ["Cart summary"],
      readFirst: [],
      questions: [],
    };
    const checks = { branch: null, commit: null, uncommitted: 0, tests: null, pull: null, tokens: 612_000 };
    const file = join(cwd, "docs", "handoffs", "checkout-rewrite", "1-to-2.md");
    mkdirSync(join(cwd, "docs", "handoffs", "checkout-rewrite"), { recursive: true });
    writeFileSync(file, handoffMarkdown({ title: "Checkout rewrite", from: 1, to: 2, outline, checks }));
    await runs.link("1", plan, cwd, 1);
    await runs.sync([{ id: "1", claude: CLAUDE }]);
    await runs.handedOff("1", CLAUDE, file, 612_000);
    await runs.link("2", plan, cwd, 2);
    await runs.sync([
      { id: "1", claude: CLAUDE },
      { id: "2", claude: OTHER },
    ]);
    await runs.handedOff("2", OTHER, join(cwd, "gone.md"), 1);
    const [past] = await runs.past(async () => null);
    expect(past?.ran[0]?.handoff).toMatchObject({
      file,
      name: join("docs", "handoffs", "checkout-rewrite", "1-to-2.md"),
      to: 2,
      outline,
    });
    expect(past?.ran[1]?.handoff).toMatchObject({ name: "gone.md", error: expect.stringMatching(/ENOENT/) });
    expect(runs.handoffSource(file)).toEqual({ cwd, from: CLAUDE });
    expect(runs.handoffSource(join(cwd, "other.md"))).toBeNull();
    await runs.sync([]);
  });
});

describe("runPlan", () => {
  const setup = (pick: string | null) => {
    const { cwd, profile } = folders();
    const plans = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    const started: { cwd: string; mode: string | null; model: string | null }[] = [];
    const picked: string[] = [];
    const deps = {
      sessions: {
        start: async (folder: string, mode: string | null, _resume: unknown, _title: unknown, model: string | null) => {
          started.push({ cwd: folder, mode, model });
          return "7";
        },
      },
      plans,
      pick: async (folder: string) => {
        picked.push(folder);
        return pick;
      },
      folder: (path: string) => path,
    };
    return { cwd, plans, deps, started, picked };
  };

  it("starts a session in the folder on its default plan's next phase, and links it to the run", async () => {
    const { cwd, plans, deps, started, picked } = setup(null);
    const run = await runPlan({ cwd, mode: "plan", model: "opus" }, deps);
    expect(run).toEqual({ id: "7", message: expect.stringContaining("Do phase 2 of docs/plan.md") });
    expect(started).toEqual([{ cwd, mode: "plan", model: "opus" }]);
    expect(picked).toEqual([]);
    expect(plans.view("7")).toMatchObject({ file: "docs/plan.md", current: 2 });
  });

  it("asks for a plan file in a folder without one, and starts nothing when the user cancels", async () => {
    const { deps, started, picked } = setup(null);
    const bare = mkdtempSync(join(tmpdir(), "plans-bare-"));
    expect(await runPlan({ cwd: bare }, deps)).toBeNull();
    expect(picked).toEqual([bare]);
    expect(started).toEqual([]);
    await expect(runPlan({ cwd: 42 }, deps)).rejects.toThrow("A plan run's folder must be a string");
  });
});

describe("PhasesDone", () => {
  it("has no checks for a session until one of its phases ends, and refuses an id that isn't text", () => {
    const phases = new PhasesDone({
      session: () => null,
      plans: { view: () => null },
      yourPulls: () => null,
      send: () => {},
    });
    expect(phases.get("1")).toBeNull();
    expect(() => phases.get(1)).toThrow("Klådler got a phase request it can't read.");
  });

  it("refuses to check a session with no conversation", async () => {
    const sent: unknown[] = [];
    const phases = new PhasesDone({
      session: () => null,
      plans: { view: () => null },
      yourPulls: () => null,
      send: (id, done) => sent.push([id, done]),
    });
    await expect(phases.check("1", 2)).rejects.toThrow("Session 1 has no conversation to check");
    expect(sent).toEqual([]);
  });

  it("gives the open checkboxes of the phase a session runs, as the file has them now, until the phase ends", async () => {
    const { cwd, plan, profile } = folders();
    const runs = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await runs.link("1", plan, cwd, 2);
    expect(await runs.openSteps("1")).toEqual(["Cart", "Pay"]);
    // Read when asked, not when the watcher next fires.
    writeFileSync(plan, PLAN.replace("[ ] Cart", "[x] Cart"));
    expect(await runs.openSteps("1")).toEqual(["Pay"]);
    expect(await runs.openSteps("9")).toBeNull();
    // Claude says the phase is done while "Pay" is still open: it isn't mid-phase any more.
    runs.calledDone("1");
    expect(await runs.openSteps("1")).toBeNull();
    await runs.sync([]);
  });

  it("goes on with the same phase from a handoff written mid-phase, and with the next once it ended", async () => {
    const { cwd, plan, profile } = folders();
    const runs = new PlanRuns(
      profile,
      () => {},
      fail,
      () => {},
    );
    await runs.link("1", plan, cwd, 2);
    await runs.sync([{ id: "1", claude: CLAUDE }]);
    expect((await runs.after(CLAUDE))?.phase).toBe(2);
    runs.calledDone("1");
    expect((await runs.after(CLAUDE))?.phase).toBe(3);
    await runs.sync([]);
  });
});

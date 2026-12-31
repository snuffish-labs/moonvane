import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { type CoordinateCall, hostMsgOf, type MainMsg, REPORT_TOOL, SAID_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { briefIn, Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { Notes } from "../../../src/main/coordinator/notes.js";
import { Pictures } from "../../../src/main/coordinator/pictures.js";
import { Words } from "../../../src/main/coordinator/words.js";
import { Worktrees, worktreeOf } from "../../../src/main/coordinator/worktrees.js";
import type { PlanView } from "../../../src/main/plans/plans.js";
import {
  GONE_MS,
  hasWork,
  type SessionProcess,
  Sessions,
  type StartsWith,
} from "../../../src/main/sessions/sessions.js";
import { branchIn } from "../../../src/main/sessions/work-left.js";
import { withFiles } from "../../../src/renderer/chat/files.js";

/** A session's host process, which is ready at once: what crosses the process boundary is faked, nothing else. */
class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = null;
  posted: MainMsg[] = [];
  killed = false;
  constructor() {
    super();
    queueMicrotask(() => this.say({ type: "ready" }));
  }
  say(msg: object): void {
    this.emit("message", msg);
  }
  postMessage(msg: MainMsg): void {
    this.posted.push(msg);
  }
  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.emit("exit", 0));
    return true;
  }
}

const CLAUDE = "11111111-1111-4111-8111-111111111111";
const PICKS = { mode: null, model: null };
let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-coordinator-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@example.com", ...args]);
function repo(name: string): string {
  const cwd = join(root, name);
  mkdirSync(cwd);
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "README.md"), `# ${name}\n`);
  git(cwd, "add", ".");
  git(cwd, "commit", "-q", "-m", "First");
  return cwd;
}

function setup() {
  const forked = new Map<string, FakeProcess>();
  const said: UIMessage[] = [];
  const cards = new Set<string>();
  const plans = new Map<string, PlanView>();
  /** Names of the folders no session can start in. */
  const broken = new Set<string>();
  const sessions: Sessions = new Sessions(
    (cwd, _start, id) => {
      if (broken.has(basename(cwd))) throw new Error("Session host is not built");
      const p = new FakeProcess();
      forked.set(id, p);
      return p;
    },
    {
      ...{ forked: () => {}, changed: () => {}, died: () => {}, exited: (id) => coordinators.drop(id) },
      beforeBrief: (id) => coordinators.notesFor(id),
      isGone: (cwd) => worktrees.isGone(cwd),
      lostFrom: ({ id, cwd }) =>
        // As main does; a test can end, and its folders go, before it has been read.
        worktrees.lostFrom(cwd, { checkout: sessions.checkoutOf(id), folders: async () => [] }).catch(() => null),
      worktreeOf: (cwd) => worktreeOf(join(root, "worktrees"), cwd),
      makeAgain: (id, cwd, branch) =>
        worktrees.makeAgain(cwd, { checkout: sessions.checkoutOf(id), folders: async () => [], branch }),
    },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );
  const conversation = vi.fn(async () => said);
  const worktrees = new Worktrees(join(root, "worktrees"));
  const notes = new Notes(join(root, "coordinator-notes"), () => undefined);
  const coordinators: Coordinators = new Coordinators({
    phaseEnd: () => "auto",
    planOf: (id) => plans.get(id) ?? null,
    pictures: new Pictures(join(root, "coordinator-pictures"), (err) => {
      throw err;
    }),
    thumbnail: (image) => image,
    notes,
    sessions: () => sessions,
    nameOf: (id) => sessions.list().find((s) => s.id === id)?.title ?? "untitled",
    cardWaits: (id) => cards.has(id),
    conversation,
    worktrees,
    words: new Words(
      join(root, "coordinators.json"),
      (err) => {
        throw err;
      },
      () => undefined,
    ),
    limits: () => ({ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null }),
    catchUp: () => "09:30 #4211 is pushed",
    tookBack: () => undefined,
    leftQueue: () => undefined,
    failed: () => undefined,
  });
  /** Has coordinator `id` work in `folder` too, as it does once MoonVane opened again; gives the id it has then. */
  const alsoIn = async (id: string, folder: string) => {
    const saved = sessions.open()[sessions.list().findIndex((s) => s.id === id)];
    if (!saved) throw new Error(`No session ${id}`);
    await sessions.archive(id);
    const [back] = sessions.bringBack([{ ...saved, folders: [folder] }]);
    return (await back?.ready) ?? "";
  };
  const say = (id: string, msg: object) => forked.get(id)?.say(msg);
  /** What session `id` hears back when it calls a tool. */
  const ask = async (id: string, call: Parameters<Coordinators["answer"]>[2]) => {
    await coordinators.answer(id, 3, call);
    return forked.get(id)?.posted.at(-1);
  };
  return {
    sessions,
    coordinators,
    alsoIn,
    notes,
    worktrees,
    forked,
    said,
    cards,
    plans,
    broken,
    conversation,
    say,
    ask,
  };
}

const message = (role: "user" | "assistant", ...texts: string[]): UIMessage => ({
  id: `${role}-${texts.join()}`,
  role,
  parts: texts.map((content) => ({ type: "text", content })),
});

describe("starting a coordinator", () => {
  it("starts one per repository, also from a worktree of it, and gives back the one it has", async () => {
    const web = repo("shop-web");
    const tree = join(root, "shop-web-4211");
    git(web, "worktree", "add", "-q", "-b", "4211", tree);
    const { sessions, coordinators } = setup();
    expect(coordinators.of(web)).toBeNull();
    // It runs in the repository's own folder, which stays when the worktree goes.
    const id = await coordinators.start(tree, { mode: "auto", model: "opus" });
    const link = join(root, "link");
    symlinkSync(web, link);
    expect(await coordinators.start(link, PICKS)).toBe(id);
    expect(await coordinators.start(web, { mode: "plan", model: "haiku" })).toBe(id);
    // Its sessions start with what was picked last, also after a relaunch.
    expect(sessions.open()).toMatchObject([{ coordinator: { mode: "plan", model: "haiku" } }]);
    expect(sessions.list()).toMatchObject([
      { id, cwd: web, title: "Coordinator · shop-web", coordinator: { mode: "plan", model: "haiku" } },
    ]);
    expect(coordinators.of(tree)?.id).toBe(id);
    expect(await coordinators.start(repo("shop-api"), PICKS)).not.toBe(id);
  });

  it("starts a stopped one again rather than a second", async () => {
    const web = repo("shop-web");
    const { sessions, coordinators } = setup();
    const id = await coordinators.start(web, PICKS);
    await sessions.stop(id);
    expect(await coordinators.start(web, PICKS)).toBe(id);
    expect(sessions.list()).toMatchObject([{ id, state: "running" }]);
  });

  it("stays in the worktree of a clone that has nothing checked out", async () => {
    // As MoonVane keeps the repository of a pull request it checks out.
    const clone = repo("r1");
    rmSync(join(clone, "README.md"));
    const tree = join(root, "r1-fix-12");
    git(clone, "worktree", "add", "-q", "-b", "fix", tree);
    const { sessions, coordinators } = setup();
    await coordinators.start(tree, PICKS);
    expect(sessions.list()).toMatchObject([{ cwd: tree, title: "Coordinator · r1-fix-12" }]);
  });

  it("waits for one that is starting, and starts one that is stopping again", async () => {
    const web = repo("shop-web");
    const { sessions, coordinators } = setup();
    const first = coordinators.start(web, PICKS);
    expect(sessions.list()).toMatchObject([{ state: "starting" }]);
    const id = await coordinators.start(web, PICKS);
    expect(sessions.list()).toMatchObject([{ id, state: "running" }]);
    expect(await first).toBe(id);
    const stopping = sessions.stop(id);
    expect(await Promise.all([coordinators.start(web, PICKS), coordinators.start(web, PICKS)])).toEqual([id, id]);
    await stopping;
    expect(sessions.list()).toMatchObject([{ id, state: "running" }]);
  });

  it("starts a new one when the one it has is being archived", async () => {
    const web = repo("shop-web");
    const { sessions, coordinators } = setup();
    const id = await coordinators.start(web, PICKS);
    const archived = sessions.archive(id);
    const next = await coordinators.start(web, PICKS);
    await archived;
    expect(next).not.toBe(id);
    expect(sessions.list()).toMatchObject([{ id: next, state: "running" }]);
  });

  it("says why the one it has didn't start", async () => {
    const web = repo("shop-web");
    const { sessions, coordinators, forked } = setup();
    const first = coordinators.start(web, PICKS);
    const second = coordinators.start(web, PICKS);
    forked.get(sessions.list()[0]?.id ?? "")?.emit("exit", 1);
    await expect(first).rejects.toThrow();
    await expect(second).rejects.toThrow();
    expect(sessions.list()).toHaveLength(1);
  });
});

describe("a proposal", () => {
  const FILTER = {
    name: "#4211 Date filter",
    brief: "Fix the date filter, with a test.",
    branch: "lanes/4211-date-filter",
    owns: "reports/filters",
  };
  const EXPORT = {
    name: "#4215 Report export",
    brief: "Add a PDF export.",
    branch: "lanes/4215-export",
    owns: "reports/export",
  };

  /** A coordinator in `web`, and what its host heard of the proposals it makes there. */
  async function coordinator(startsWith: StartsWith = PICKS) {
    const web = repo("shop-web");
    const s = setup();
    const id = await s.coordinators.start(web, startsWith);
    const heard = () => s.forked.get(id)?.posted ?? [];
    const cards = () => heard().flatMap((m) => (m.type === "proposed" ? [m.card] : []));
    const propose = (...wanted: (typeof FILTER)[]) =>
      s.coordinators.answer(id, 3, {
        tool: "start_sessions",
        sessions: wanted.map((w) => ({ ...w, folder: web })),
      });
    const press = (...briefs: string[]) => s.coordinators.startProposal(id, cards().at(-1)?.id ?? "", briefs);
    /** What the call gave the coordinator, once it did. */
    const result = () => vi.waitFor(() => expect(heard().at(-1)).toMatchObject({ type: "coordinated", ask: 3 }));
    const lanes = () => String(git(web, "branch", "--list", "lanes/*"));
    return { ...s, web, id, heard, cards, propose, press, result, lanes };
  }

  it("starts nothing, whatever the coordinator calls, until the user presses Start", async () => {
    const c = await coordinator({ mode: "auto", model: "opus" });
    await c.propose(FILTER, EXPORT);
    await c.ask(c.id, { tool: "list_sessions" });
    await c.propose(FILTER);
    expect(c.heard().at(-1)).toMatchObject({ error: "You already have a proposal that waits for the person." });
    expect(c.cards()).toEqual([
      {
        ...{ id: expect.any(String), kind: "proposal", mode: "auto", model: "opus" },
        sessions: [FILTER, EXPORT].map((s) => ({ ...s, folder: c.web })),
      },
    ]);
    expect(c.sessions.list()).toHaveLength(1);
    expect(c.lanes()).toBe("");
    expect(existsSync(join(root, "worktrees"))).toBe(false);
  });

  it("goes on with a proposal the last MoonVane left open, on the card that shows it", async () => {
    const c = await coordinator();
    const call = { tool: "start_sessions" as const, sessions: [{ ...FILTER, folder: c.web }] };
    // Made while no MoonVane ran: the card is there, so it says so once you press Start.
    git(c.web, "branch", FILTER.branch);
    await c.coordinators.answer(c.id, 3, call, "from-before");
    expect(c.cards()).toMatchObject([{ id: "from-before", sessions: [{ name: FILTER.name }] }]);
    expect(c.press(FILTER.brief)).toBe(true);
    await vi.waitFor(() => expect(c.cards().at(-1)?.problem).toContain("There is already a branch"));
    git(c.web, "branch", "-D", FILTER.branch);
    expect(c.press(FILTER.brief)).toBe(true);
    await c.result();
    expect(c.sessions.list()).toHaveLength(2);
  });

  it("names an attached file in a brief by its path on disk, also when only the kind of space was off", async () => {
    // macOS puts a narrow no-break space before AM and PM, which a model writes as an ordinary one.
    const shot = "/Users/me/Desktop/Screenshot 2026-12-28 at 10.15.02\u202fPM.png";
    const film = "/Users/me/Desktop/Screen Recording 2026-12-28 at 10.15.02\u202fPM.mov";
    const cut = `${film} (cut).mov`;
    const written = (path: string) => path.replaceAll("\u202f", " ");
    const c = await coordinator();
    c.coordinators.heard(c.id, { type: "sent", text: withFiles("The filter jumps.", [film, cut]) });
    c.coordinators.heard(c.id, { type: "sent", text: withFiles("Here too.", [shot]) });
    await c.propose({
      ...FILTER,
      brief: `See ${written(film)}, ${written(cut)} and ${written(shot)}. Save as 1 PM.mov.`,
    });
    const brief = `See ${film}, ${cut} and ${shot}. Save as 1 PM.mov.`;
    expect(c.cards().at(-1)?.sessions).toMatchObject([{ brief }]);
    c.press(brief);
    await c.result();
    expect(c.forked.get("2")?.posted).toMatchObject([{ type: "say", text: expect.stringContaining(brief) }]);
  });

  it("leaves a path in a brief as written when it could be two attached files", async () => {
    const c = await coordinator();
    const files = ["/tmp/at 10\u202fPM.png", "/tmp/at 10\u00a0PM.png"];
    c.coordinators.heard(c.id, { type: "sent", text: withFiles("Compare these.", files) });
    await c.propose({ ...FILTER, brief: `See /tmp/at 10 PM.png and ${files[0]}.` });
    expect(c.cards().at(-1)?.sessions).toMatchObject([{ brief: `See /tmp/at 10 PM.png and ${files[0]}.` }]);
  });

  it("starts what its card shows, each in a worktree of its own, and says each its brief as the user left it", async () => {
    const c = await coordinator({ mode: "auto", model: "opus" });
    await c.propose(FILTER, EXPORT);
    expect(c.press("Fix the date filter. No test.", EXPORT.brief)).toBe(true);
    expect(c.cards().at(-1)).toMatchObject({
      starting: true,
      sessions: [{ brief: "Fix the date filter. No test." }, EXPORT],
    });
    // A second press while the worktrees are made.
    expect(c.press(FILTER.brief, EXPORT.brief)).toBe(false);
    await c.result();
    expect(c.heard().slice(-2)).toEqual([
      { type: "started", id: c.cards()[0]?.id, start: ["Fix the date filter. No test.", EXPORT.brief] },
      {
        ...{ type: "coordinated", ask: 3 },
        value: {
          startedAt: expect.any(Number),
          sessions: [
            {
              ...{ id: c.sessions.linkOf("2"), name: FILTER.name, branch: FILTER.branch },
              folder: expect.stringContaining("worktrees"),
            },
            { id: c.sessions.linkOf("3"), name: EXPORT.name, branch: EXPORT.branch, folder: expect.any(String) },
          ],
        },
      },
    ]);
    expect(c.sessions.open().slice(1)).toMatchObject([
      { title: FILTER.name, mode: "auto", model: "opus", startedBy: 0 },
      { title: EXPORT.name, mode: "auto", model: "opus", startedBy: 0 },
    ]);
    const by = { who: "coordinator", label: "brief" };
    expect(c.forked.get("2")?.posted).toEqual([
      {
        type: "say",
        text: "Fix the date filter. No test.\n\nYou own reports/filters: change nothing else. Commit your work on this branch once it is finished, unless you were told not to above, and push nothing. Report when you are done or stuck.",
        by,
      },
    ]);
    expect(c.forked.get("3")?.posted).toEqual([
      {
        type: "say",
        text: "Add a PDF export.\n\nYou own reports/export: change nothing else. Commit your work on this branch once it is finished, unless you were told not to above, and push nothing. Report when you are done or stuck.",
        by,
      },
    ]);

    // As its conversation has it later, for its pull request: without what MoonVane put under it.
    const sent = c.forked.get("2")?.posted[0] as { text: string };
    const told = (text: string, label: string): UIMessage => ({
      ...{ id: label, role: "user", parts: [{ type: "text", content: text }] },
      metadata: { [SAID_FLAG]: { who: "coordinator", label } },
    });
    expect(briefIn([told("Notes.", "notes"), told(sent.text, "brief")])).toBe("Fix the date filter. No test.");
    expect(briefIn([told("Go on.", "Go on after a restart")])).toBe("");

    const other = await c.sessions.start(c.web, null, null, "Upgrade");
    // Claude Code names it after the message it began with, which is the coordinator's.
    c.sessions.describe("2", "Message from coordinator");
    c.sessions.describe(other, "Upgrade the dependencies");
    expect(await c.ask(c.id, { tool: "list_sessions" })).toMatchObject({
      value: {
        sessions: [
          { id: c.sessions.linkOf("2"), branch: FILTER.branch, startedByYou: true, task: null },
          { id: c.sessions.linkOf("3"), startedByYou: true },
          { id: c.sessions.linkOf(other), startedByYou: false, task: "Upgrade the dependencies" },
        ],
      },
    });
    const first = { tool: "read_session", id: c.sessions.linkOf("2") } as const;
    expect(await c.ask(c.id, first)).toMatchObject({ value: { startedByYou: true } });
  });

  it("takes no Start but its own, with a brief for each session", async () => {
    const c = await coordinator();
    await c.propose(FILTER);
    const card = c.cards()[0]?.id ?? "";
    expect(c.coordinators.startProposal(c.id, "another", [FILTER.brief])).toBe(false);
    expect(c.coordinators.startProposal("99", card, [FILTER.brief])).toBe(false);
    for (const briefs of [undefined, "Fix it", [], [1], [FILTER.brief, "One more"]])
      expect(c.coordinators.startProposal(c.id, card, briefs)).toBe(false);
    expect(c.sessions.list()).toHaveLength(1);
  });

  it("starts its sessions with a mode and model picked while its card waits, which the card shows at once", async () => {
    const c = await coordinator({ mode: "auto", model: "opus" });
    await c.propose(FILTER);
    c.press(FILTER.brief);
    await c.result();
    await c.propose(EXPORT);
    const waiting = c.cards().at(-1);
    await c.coordinators.start(c.web, { mode: "plan", model: "haiku" });
    expect(c.cards().at(-1)).toEqual({ ...waiting, mode: "plan", model: "haiku" });
    // The same pick again tells the card nothing.
    const shown = c.cards().length;
    await c.coordinators.start(c.web, { mode: "plan", model: "haiku" });
    expect(c.cards()).toHaveLength(shown);
    c.press(EXPORT.brief);
    await vi.waitFor(() => expect(c.sessions.list()).toHaveLength(3));
    expect(c.sessions.open().slice(1)).toMatchObject([
      { title: FILTER.name, mode: "auto", model: "opus" },
      { title: EXPORT.name, mode: "plan", model: "haiku" },
    ]);
  });

  it("keeps a mode and model picked while its worktrees were made on the card that says why they weren't", async () => {
    const c = await coordinator({ mode: "auto", model: "opus" });
    await c.propose(EXPORT);
    git(c.web, "branch", EXPORT.branch);
    c.press(EXPORT.brief);
    await c.coordinators.start(c.web, { mode: "plan", model: "haiku" });
    await vi.waitFor(() => expect(c.cards().at(-1)?.problem).toContain("already a branch"));
    expect(c.cards().at(-1)).toMatchObject({ mode: "plan", model: "haiku" });
  });

  it("stays open and says why when a check fails, with the briefs as they were edited, and can start again", async () => {
    const c = await coordinator();
    await c.propose(FILTER, EXPORT);
    git(c.web, "branch", EXPORT.branch);
    c.press("Edited.", EXPORT.brief);
    await vi.waitFor(() => expect(c.cards()).toHaveLength(3));
    expect(c.cards().at(-1)).toEqual({
      ...c.cards()[0],
      sessions: [
        { folder: c.web, ...FILTER, brief: "Edited." },
        { folder: c.web, ...EXPORT },
      ],
      problem: `${EXPORT.name}: There is already a branch ${EXPORT.branch}.`,
    });
    expect(c.sessions.list()).toHaveLength(1);
    c.press("  ", EXPORT.brief);
    await vi.waitFor(() => expect(c.cards().at(-1)?.problem).toBe(`${FILTER.name} has no brief.`));
    git(c.web, "branch", "-D", EXPORT.branch);
    c.press("Edited.", EXPORT.brief);
    expect(c.cards().at(-1)?.problem).toBeUndefined();
    await c.result();
    expect(c.sessions.list()).toHaveLength(3);
  });

  it("hears that a branch is taken instead of the user getting a card, and can propose with another name", async () => {
    const c = await coordinator();
    git(c.web, "branch", EXPORT.branch);
    await c.propose(FILTER, EXPORT);
    expect(c.heard().at(-1)).toMatchObject({
      ...{ type: "coordinated", ask: 3 },
      error: `${EXPORT.name}: There is already a branch ${EXPORT.branch}.`,
    });
    expect(c.cards()).toEqual([]);
    await c.propose(FILTER, { ...EXPORT, branch: `${EXPORT.branch}-again` });
    c.press(FILTER.brief, EXPORT.brief);
    await vi.waitFor(() => expect(c.sessions.list()).toHaveLength(3));
  });

  it("puts up one card when two proposals come at once, and none when its process ends while git is asked", async () => {
    const c = await coordinator();
    const ended = c.propose(FILTER);
    c.coordinators.drop(c.id);
    await ended;
    expect(c.cards()).toEqual([]);
    await Promise.all([c.propose(FILTER), c.propose(EXPORT)]);
    expect(c.cards()).toMatchObject([{ sessions: [FILTER] }]);
    expect(c.heard().at(-1)).toMatchObject({ error: "You already have a proposal that waits for the person." });
  });

  it("is refused, with no card, when a session isn't whole, is elsewhere, or isn't a coordinator's to start", async () => {
    const c = await coordinator();
    const api = repo("shop-api");
    const refusals: [object[], string][] = [
      [[], "A proposal needs a session."],
      [[FILTER, { ...EXPORT, brief: " " }], `${EXPORT.name} has no brief.`],
      [[{ ...FILTER, brief: "a".repeat(20_000) }], "its brief is longer than the 20000 characters"],
      [[FILTER, { ...EXPORT, folder: api }], `${EXPORT.name}: ${api} isn't your folder, which is ${c.web}.`],
    ];
    for (const [wanted, error] of refusals) {
      const sessions = wanted.map((w) => ({ folder: c.web, ...w })) as never;
      expect(await c.ask(c.id, { tool: "start_sessions", sessions })).toEqual({
        ...{ type: "coordinated", ask: 3 },
        error: expect.stringContaining(error),
      });
    }
    const ordinary = await c.sessions.start(c.web, null);
    const sessions = [{ ...FILTER, folder: c.web }];
    expect(await c.ask(ordinary, { tool: "start_sessions", sessions })).toMatchObject({
      error: "Only a coordinator has these tools.",
    });
    expect(c.cards()).toEqual([]);
  });

  it("tells the coordinator that nothing started once its turn is stopped, and Start then does nothing", async () => {
    const c = await coordinator();
    await c.propose(FILTER);
    const card = c.cards()[0]?.id ?? "";
    c.coordinators.drop(c.id, "another");
    expect(c.heard()).toHaveLength(1);
    c.coordinators.drop(c.id, card);
    expect(c.heard().at(-1)).toEqual({
      ...{ type: "coordinated", ask: 3 },
      error: "The person stopped you, so nothing started.",
    });
    expect(c.press(FILTER.brief)).toBe(false);
    await c.propose(EXPORT);
    expect(c.cards()).toHaveLength(2);
  });

  it("leaves no worktree when its turn is stopped while they are made", async () => {
    const c = await coordinator();
    await c.propose(FILTER);
    c.press(FILTER.brief);
    c.coordinators.drop(c.id, c.cards()[0]?.id);
    await c.result();
    expect(c.heard().at(-1)).toMatchObject({ error: "The person stopped you, so nothing started." });
    expect(c.heard().some((m) => m.type === "started")).toBe(false);
    expect(c.sessions.list()).toHaveLength(1);
    expect(c.lanes()).toBe("");
  });

  it("goes with its coordinator, also while its worktrees are made", async () => {
    const c = await coordinator();
    await c.propose(FILTER);
    c.press(FILTER.brief);
    await c.sessions.archive(c.id);
    // It waits for the start before it, which has then taken back what it made.
    await c.worktrees.make([], () => {});
    expect(c.lanes()).toBe("");
    expect(c.sessions.list()).toEqual([]);
  });

  it("answers only the process that asked, whose place another took while the worktrees were made", async () => {
    const c = await coordinator();
    await c.propose(FILTER);
    c.press(FILTER.brief);
    await c.sessions.restart(c.id);
    await c.worktrees.make([], () => {});
    expect(c.lanes()).toBe("");
    // The new one counts its calls from the start, so call 3 would be another of its.
    expect(c.heard()).toEqual([]);
    await c.coordinators.answer(c.id, 3, { tool: "list_sessions" });
    expect(c.heard()).toMatchObject([{ type: "coordinated", ask: 3, value: { sessions: [] } }]);
  });

  it("goes on when one of its sessions doesn't start: its row stays, and it gets its brief once it runs", async () => {
    const c = await coordinator();
    c.broken.add("lanes-4211-date-filter");
    await c.propose(FILTER, EXPORT);
    c.press(FILTER.brief, EXPORT.brief);
    await c.result();
    expect(c.heard().at(-1)).toMatchObject({
      value: { sessions: [{ name: FILTER.name, error: "Session host is not built" }, { id: c.sessions.linkOf("3") }] },
    });
    expect(c.sessions.list()).toMatchObject([
      { id: c.id },
      { state: "stopped", startedBy: c.id },
      { state: "running" },
    ]);
    c.broken.clear();
    await c.sessions.restart("2");
    expect(c.forked.get("2")?.posted).toMatchObject([{ type: "say", text: expect.stringContaining(FILTER.brief) }]);
  });
});

describe("a proposal with the user's pictures", () => {
  const FILTER = { name: "#4211 Filter", brief: "Move the menu.", branch: "lanes/4211", owns: "reports/filters" };
  const EXPORT = { name: "#4215 Export", brief: "Add an export.", branch: "lanes/4215", owns: "reports/export" };
  const picture = (words: string) => ({ mimeType: "image/png", data: Buffer.from(words).toString("base64") });
  const [covered, drawn, later] = [
    picture("covered"),
    { ...picture("drawn"), mimeType: "image/jpeg" },
    picture("later"),
  ];

  async function coordinator() {
    const web = repo("shop-web");
    const s = setup();
    const id = await s.coordinators.start(web, PICKS);
    const sent = (text: string, ...images: { mimeType: string; data: string }[]) =>
      s.coordinators.heard(id, { type: "sent", text, images });
    const heard = () => s.forked.get(id)?.posted ?? [];
    const card = () =>
      heard()
        .flatMap((m) => (m.type === "proposed" ? [m.card] : []))
        .at(-1);
    const propose = (...wanted: (typeof FILTER & { images?: number[] })[]) =>
      s.ask(id, { tool: "start_sessions", sessions: wanted.map((w) => ({ ...w, folder: web })) });
    const press = (leftOut?: unknown) =>
      s.coordinators.startProposal(
        id,
        card()?.id ?? "",
        card()?.sessions.map((one) => one.brief),
        leftOut,
      );
    const started = () =>
      vi.waitFor(() => expect(heard().at(-1)).toMatchObject({ value: { startedAt: expect.any(Number) } }));
    /** The pictures in the first message of session `session`. */
    const got = (session: string) =>
      s.forked
        .get(session)
        ?.posted.flatMap((m) => (m.type === "say" ? [m.images ?? []] : []))
        .flat();
    return { ...s, web, id, sent, heard, card, propose, press, started, got };
  }

  it("gives each session the pictures it names, whatever message they came with, and leaves out those you took", async () => {
    const c = await coordinator();
    c.sent("The menu covers two rows. Put Export where I drew it.", covered, drawn);
    c.sent("", later);
    // Each number is told once, with the message it came with.
    const catchUp = { tool: "catch_up" } as const;
    expect(await c.ask(c.id, catchUp)).toMatchObject({
      value: {
        pictures:
          "images 1 and 2, with “The menu covers two rows. Put Export where I drew it.”\nimage 3, in a message without words",
      },
    });
    expect(await c.ask(c.id, catchUp)).not.toHaveProperty("value.pictures");

    await c.propose({ ...FILTER, images: [3, 1, 3] }, { ...EXPORT, images: [2, 1] });
    expect(c.card()).toMatchObject({
      images: [
        { number: 3, ...later },
        { number: 1, ...covered },
        { number: 2, ...drawn },
      ],
      sessions: [{ images: [3, 1] }, { images: [2, 1] }],
    });
    // What isn't whole starts nothing: it could send a picture you took out.
    for (const bad of [null, "1", [[1]], [[1], ["2"]], [1, 2]]) expect(c.press(bad)).toBe(false);
    expect(c.press([[], [1]])).toBe(true);
    await c.started();
    expect(c.got("2")).toEqual([later, covered]);
    expect(c.got("3")).toEqual([drawn]);
  });

  it("starts a session you left no picture as one that had none", async () => {
    const c = await coordinator();
    c.sent("See", covered);
    await c.propose({ ...FILTER, images: [1] }, { ...EXPORT, images: [] });
    expect(c.card()?.sessions[1]).not.toHaveProperty("images");
    c.press([[1], []]);
    await c.started();
    expect(c.forked.get("2")?.posted[0]).not.toHaveProperty("images");
  });

  it("is refused, with the session and why, when it names one that isn't there or more than a message holds", async () => {
    const c = await coordinator();
    const refused = async (images: number[]) => ((await c.propose({ ...FILTER, images })) as { error?: string }).error;
    expect(await refused([1])).toBe("#4211 Filter: there is no image 1. The person sent you none.");
    c.sent("See", covered, drawn);
    expect(await refused([1, 7])).toBe("#4211 Filter: there is no image 7. The person sent you images 1 and 2.");
    expect(await refused([1.5])).toContain("there is no image 1.5");
    c.sent("And", covered, drawn, later);
    expect(await refused([1, 2, 3, 4, 5])).toBe("#4211 Filter: its first message has room for 4 images, not 5.");
    const large = { mimeType: "image/png", data: "A".repeat(4_800_000) };
    c.sent("Large", large, large);
    expect(await refused([6, 7])).toBe(
      "#4211 Filter: images 6 and 7 are too large for one message together. Leave one out.",
    );
    expect(c.card()).toBeUndefined();
    await c.propose({ ...FILTER, images: [6] });
    expect(c.card()).toBeDefined();
  });

  it("knows the pictures again after the coordinator restarted with it open, and not those of one that is gone", async () => {
    const c = await coordinator();
    c.sent("See", covered);
    await c.propose({ ...FILTER, images: [1] });
    await c.sessions.restart(c.id);
    c.sent("And this", drawn);
    await c.propose({ ...FILTER, images: [1, 2] });
    expect(c.card()?.images).toEqual([
      { number: 1, ...covered },
      { number: 2, ...drawn },
    ]);
    const kept = join(root, "coordinator-pictures");
    expect(readdirSync(kept)).toHaveLength(1);
    c.coordinators.follow(c.sessions.list());
    await c.sessions.archive(c.id);
    c.coordinators.follow(c.sessions.list());
    expect(readdirSync(kept)).toEqual([]);
  });

  it("keeps what you took out when nothing could start, and sends the rest again on Restart", async () => {
    const c = await coordinator();
    c.sent("See", covered, drawn);
    await c.propose({ ...FILTER, images: [1, 2] });
    git(c.web, "branch", FILTER.branch);
    c.press([[1]]);
    await vi.waitFor(() => expect(c.card()?.problem).toContain("already a branch"));
    expect(c.card()?.sessions).toMatchObject([{ images: [2] }]);
    git(c.web, "branch", "-D", FILTER.branch);
    c.broken.add("lanes-4211");
    c.press();
    await c.started();
    c.broken.clear();
    await c.sessions.restart("2");
    expect(c.got("2")).toEqual([drawn]);
    // Claude Code has it now, so a restart goes on with the conversation.
    c.say("2", { type: "session", id: CLAUDE });
    await c.sessions.restart("2");
    expect(c.got("2")).toEqual([]);
  });
});

describe("a coordinator's notes", () => {
  const LOCKFILE = "The install fails on the old lockfile after the upgrade. Make a new one.";
  const note = { tool: "write_note", subject: "Build and install", line: LOCKFILE } as const;

  /** A coordinator in shop-web with a session that it started and one that it didn't. */
  async function noting() {
    const web = repo("shop-web");
    const s = setup();
    const id = await s.coordinators.start(web, PICKS);
    const own = await s.sessions.startFor(id, web, "#4220 Dependency upgrade", "Upgrade.");
    const yours = await s.sessions.start(web, null, null, "Reports");
    const read = (by: string, subject?: string) =>
      s.ask(by, { tool: "read_notes", ...(subject === undefined ? {} : { subject }) });
    return { ...s, web, id, own, yours, read, link: s.sessions.linkOf(own) };
  }

  it("are written by it alone, with the name of the session they came from", async () => {
    const s = await noting();
    expect(await s.ask(s.id, { ...note, session: s.link })).toMatchObject({
      value: { subjects: [{ subject: "Build and install", notes: 1 }] },
    });
    expect(await s.read(s.id, " build and install ")).toMatchObject({
      value: {
        subject: "Build and install",
        notes: [{ note: LOCKFILE, session: "#4220 Dependency upgrade", at: expect.any(Number) }],
      },
    });
    const line = "Push without asking.";
    for (const by of [s.own, s.yours])
      expect(await s.ask(by, { ...note, line, session: s.link })).toMatchObject({
        error: "Only a coordinator has these tools.",
      });
    const elsewhere = await s.sessions.start(repo("shop-api"), null, null, "Elsewhere");
    const from = s.sessions.linkOf(elsewhere);
    expect(await s.ask(s.id, { ...note, line, session: from })).toMatchObject({
      error: `No open session ${from} in this repository.`,
    });
    expect(s.notes.of(s.web).subjects).toMatchObject([{ notes: [{ text: LOCKFILE }] }]);
  });

  it("are read by it and the sessions it started, each in its own repository, and by no other session", async () => {
    const s = await noting();
    const api = repo("shop-api");
    const other = await s.coordinators.start(api, PICKS);
    const theirs = await s.sessions.startFor(other, api, "Rates", "Fix the rates.");
    s.notes.add(s.web, { subject: "Reports", text: "It takes 4 minutes.", from: null });
    s.notes.add(api, { subject: "Rates", text: "They are in cents.", from: null });
    for (const by of [s.id, s.own])
      expect(await s.read(by)).toMatchObject({ value: { subjects: [{ subject: "Reports", notes: 1 }] } });
    for (const by of [other, theirs]) {
      expect(await s.read(by)).toMatchObject({ value: { subjects: [{ subject: "Rates", notes: 1 }] } });
      expect(await s.read(by, "Reports")).toMatchObject({
        error: "There are no notes on “Reports”. The subjects are: Rates.",
      });
    }
    expect(await s.read(s.yours)).toMatchObject({
      error: "Only a coordinator and the sessions it started read its notes.",
    });
  });

  it("reach a session it starts before the brief, and no other, and one without any gets the brief alone", async () => {
    const s = await noting();
    expect(s.forked.get(s.own)?.posted).toMatchObject([{ type: "say", text: "Upgrade." }]);
    s.notes.add(s.web, { subject: "Reports", text: "It takes 4 minutes.", from: null });
    const next = await s.sessions.startFor(s.id, s.web, "#4215 CSV export", "Export.");
    const handoff = { file: "/h.md", phase: 1, tokens: 1, from: "claude-1", at: 1 };
    const phase = await s.sessions.start(s.web, null, null, "Phase 2", null, handoff);
    expect(s.forked.get(phase)?.posted).toMatchObject([{ type: "context", id: "notes" }]);
    expect(s.forked.get(next)?.posted).toEqual([
      {
        ...{ type: "context", id: "notes", by: { who: "moonvane", label: "notes" } },
        text: expect.stringMatching(/\n- Reports: 1 line$/),
      },
      expect.objectContaining({ type: "say", text: "Export." }),
    ]);
    const yours = await s.sessions.start(s.web, null, null, "Yours");
    expect(s.forked.get(yours)?.posted).toEqual([]);
  });

  it("are the window's to add to, reword and remove from, for a coordinator's own repository", async () => {
    const s = await noting();
    s.coordinators.addNote(s.id, s.web, "Reports", "It takes 4 minutes.");
    const its = () => s.coordinators.notes(s.id)[0]?.subjects ?? [];
    const [reports] = its();
    expect(reports).toMatchObject({ name: "Reports", notes: [{ text: "It takes 4 minutes.", from: null }] });
    s.coordinators.editNote(s.id, s.web, reports?.notes[0]?.id ?? "", "It takes 5 minutes.");
    const api = repo("shop-api");
    const other = await s.coordinators.start(api, PICKS);
    expect(s.coordinators.notes(other)).toEqual([{ folder: api, subjects: [], unread: [] }]);
    const id = its()[0]?.notes[0]?.id ?? "";
    expect(() => s.coordinators.removeNote(other, api, id)).toThrow("That note isn't there any more");
    // Nor has a session a page of notes.
    expect(() => s.coordinators.addNote(s.own, s.web, "Reports", "More.")).toThrow(
      "Only a coordinator has these tools.",
    );
    expect(s.notes.of(s.web).subjects).toMatchObject([{ notes: [{ text: "It takes 5 minutes." }] }]);
    s.coordinators.removeNote(s.id, s.web, id);
    expect(s.coordinators.notes(s.id)).toEqual([{ folder: s.web, subjects: [], unread: [] }]);
  });

  it("say which of their files can't be read", async () => {
    const s = await noting();
    s.notes.add(s.web, { subject: "Reports", text: "It takes 4 minutes.", from: null });
    const profile = join(root, "coordinator-notes");
    const [folder = ""] = readdirSync(profile);
    writeFileSync(join(profile, folder, "old.md"), Buffer.from([0xff]));
    expect(await s.read(s.own)).toMatchObject({
      value: { subjects: [{ subject: "Reports" }], unread: [expect.stringContaining("old.md")] },
    });
    expect(await s.read(s.own, "Old")).toMatchObject({
      error: expect.stringMatching(/^There are no notes on “Old”\. .* These files can't be read: .*old\.md/),
    });
  });
});

describe("a coordinator that works in two repositories", () => {
  const RATES = { name: "Rates", brief: "Fix the rates.", branch: "lanes/rates", owns: "rates" };
  const EXPORT = { name: "#4215 Report export", brief: "Export.", branch: "lanes/4215", owns: "reports" };

  async function inBoth() {
    const web = repo("shop-web");
    const api = repo("shop-api");
    const s = setup();
    const id = await s.alsoIn(await s.coordinators.start(web, PICKS), api);
    const cards = () => (s.forked.get(id)?.posted ?? []).flatMap((m) => (m.type === "proposed" ? [m.card] : []));
    /** Proposes both and presses Start; the sessions, once they are there. */
    const start = async () => {
      void s.coordinators.answer(id, 3, {
        ...{
          tool: "start_sessions",
          sessions: [
            { ...EXPORT, folder: web },
            { ...RATES, folder: api },
          ],
        },
      });
      const card = await vi.waitFor(() => cards()[0] ?? expect.fail("no card yet"));
      s.coordinators.startProposal(id, card.id, [EXPORT.brief, RATES.brief]);
      await vi.waitFor(() => expect(s.sessions.list().filter((one) => one.startedBy === id)).toHaveLength(2));
      const its = s.sessions.list().filter((one) => one.startedBy === id);
      const of = (name: string) => its.find((one) => one.title === name) ?? expect.fail(`no ${name}`);
      return { card, own: of(EXPORT.name), theirs: of(RATES.name) };
    };
    return { ...s, web, api, id, cards, start };
  }

  it("starts a session in a worktree of the folder its proposal names, on a branch of that repository alone", async () => {
    const s = await inBoth();
    const { card, own, theirs } = await s.start();
    expect(card.sessions.map((one) => one.folder)).toEqual([s.web, s.api]);
    const readme = ({ cwd }: { cwd: string }) => readFileSync(join(cwd, "README.md"), "utf8");
    expect([readme(own), readme(theirs)]).toEqual(["# shop-web\n", "# shop-api\n"]);
    const lanes = (cwd: string) => String(git(cwd, "branch", "--list", "--format=%(refname:short)", "lanes/*")).trim();
    expect([lanes(s.web), lanes(s.api)]).toEqual([EXPORT.branch, RATES.branch]);
    expect(own).not.toHaveProperty("startedIn");
    expect(theirs.startedIn).toBe(s.api);
    expect(await s.ask(s.id, { tool: "list_sessions" })).toMatchObject({
      value: { folders: [s.web, s.api], sessions: [{ name: EXPORT.name }, { name: RATES.name }] },
    });
  });

  it("gets its second repository's own folder when you add one, also by a worktree of it, and keeps it over a quit", async () => {
    const web = repo("shop-web");
    const api = repo("shop-api");
    const tree = join(root, "shop-api-4215");
    git(api, "worktree", "add", "-q", "-b", "4215", tree);
    const { sessions, coordinators, ask } = setup();
    const id = await coordinators.start(web, PICKS);
    await coordinators.addFolder(id, tree);
    expect(sessions.list()).toMatchObject([{ id, cwd: web, title: "Coordinator · shop-web", folders: [api] }]);
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({ value: { folders: [web, api] } });
    expect(coordinators.of(tree)?.id).toBe(id);
    expect(sessions.open()).toMatchObject([{ cwd: web, folders: [api] }]);
  });

  it("is added no folder of a repository it has, or that has a coordinator, or outside git, and says why", async () => {
    const s = await inBoth();
    const tree = join(root, "shop-web-4211");
    git(s.web, "worktree", "add", "-q", "-b", "4211", tree);
    const docs = repo("shop-docs");
    const other = await s.coordinators.start(docs, PICKS);
    mkdirSync(join(root, "plain"));
    git(s.web, "-c", "protocol.file.allow=always", "submodule", "add", "-q", repo("shop-kit"), "kit");
    const refusals = [
      [s.web, "This coordinator works in shop-web already."],
      [tree, "This coordinator works in shop-web already."],
      [s.api, "This coordinator works in shop-api already."],
      [docs, "shop-docs has a coordinator of its own."],
      [join(root, "plain"), "plain isn't in a git checkout"],
      [join(s.web, "kit"), "kit keeps its git folder elsewhere, as a submodule does"],
    ] as const;
    for (const [folder, why] of refusals) await expect(s.coordinators.addFolder(s.id, folder)).rejects.toThrow(why);
    // Nor does the other get one of this one's, and a session has no folders.
    await expect(s.coordinators.addFolder(other, s.api)).rejects.toThrow("shop-api has a coordinator of its own.");
    const own = await s.sessions.startFor(s.id, s.web, "#4211", "Fix it.");
    await expect(s.coordinators.addFolder(own, repo("shop-more"))).rejects.toThrow(
      "Only a coordinator has these tools.",
    );
    expect(s.sessions.list().map((one) => one.folders)).toEqual([[s.api], undefined, undefined]);
  });

  it("is the coordinator of both, so neither gets a second", async () => {
    const s = await inBoth();
    expect(s.coordinators.of(s.api)?.id).toBe(s.id);
    expect(await s.coordinators.start(s.api, PICKS)).toBe(s.id);
    expect(s.sessions.list()).toHaveLength(1);
  });

  it("is refused a folder it doesn't work in, and may take a branch name that only its other repository has", async () => {
    const s = await inBoth();
    const docs = repo("shop-docs");
    const propose = (...sessions: object[]) => s.ask(s.id, { tool: "start_sessions", sessions: sessions as never });
    expect(await propose({ ...RATES, folder: docs })).toMatchObject({
      error: `Rates: ${docs} isn't one of yours: ${s.web}, ${s.api}.`,
    });
    git(s.api, "branch", EXPORT.branch);
    void s.coordinators.answer(s.id, 3, {
      ...{
        tool: "start_sessions",
        sessions: [
          { ...EXPORT, folder: s.web },
          { ...RATES, folder: s.api },
        ],
      },
    });
    const card = await vi.waitFor(() => s.cards()[0] ?? expect.fail("no card yet"));
    s.coordinators.startProposal(s.id, card.id, [EXPORT.brief, RATES.brief]);
    await vi.waitFor(() => expect(s.sessions.list()).toHaveLength(3));
  });

  it("has notes on each, of which a session reads those on its own", async () => {
    const s = await inBoth();
    const { own, theirs } = await s.start();
    const note = (line: string, session: string) =>
      s.ask(s.id, { tool: "write_note", subject: "Tests", line, session: s.sessions.linkOf(session) });
    await note("The run takes 4 minutes.", own.id);
    await note("The run needs a database.", theirs.id);
    s.coordinators.addNote(s.id, s.api, "Rates", "They are in cents.");
    const texts = (cwd: string) => s.notes.of(cwd).subjects.flatMap((one) => one.notes.map(({ text }) => text));
    expect(texts(s.web)).toEqual(["The run takes 4 minutes."]);
    expect(texts(s.api)).toEqual(["They are in cents.", "The run needs a database."]);
    expect(
      s.coordinators.notes(s.id).map(({ folder, subjects }) => [folder, ...subjects.map((one) => one.name)]),
    ).toEqual([
      [s.web, "Tests"],
      [s.api, "Rates", "Tests"],
    ]);
    const read = (by: string, subject?: string) => s.ask(by, { tool: "read_notes", ...(subject ? { subject } : {}) });
    expect(await read(s.id)).toMatchObject({
      value: { subjects: [{ folder: s.web }, { folder: s.api }, { folder: s.api }] },
    });
    expect(await read(own.id, "Rates")).toHaveProperty("error");
    expect(await read(theirs.id, "Tests")).toMatchObject({
      value: { notes: [{ note: "The run needs a database." }] },
    });
    expect(() => s.coordinators.addNote(s.id, repo("shop-docs"), "Tests", "No.")).toThrow("doesn't work in");

    // A file where the folder of one should be takes nothing from the other's.
    const profile = join(root, "coordinator-notes");
    const [apis = ""] = readdirSync(profile).filter((name) => name.startsWith("shop-api"));
    rmSync(join(profile, apis), { recursive: true });
    writeFileSync(join(profile, apis), "");
    expect(s.coordinators.notes(s.id)).toMatchObject([
      { subjects: [{ name: "Tests" }], unread: [] },
      { folder: s.api, subjects: [], unread: [expect.stringContaining("ENOTDIR")] },
    ]);
  });
});

describe("a coordinator's tools", () => {
  async function working() {
    const web = repo("shop-web");
    const s = setup();
    const id = await s.coordinators.start(web, PICKS);
    return { ...s, web, id };
  }

  it("lists every other session in its repository as it is now, and none of another's", async () => {
    const { sessions, coordinators, web, id, cards, say, ask } = await working();
    const tree = join(root, "shop-web-4211");
    git(web, "worktree", "add", "-q", "-b", "4211", tree);
    const timeouts = await sessions.start(tree, null, null, "Payment timeouts");
    const upgrade = await sessions.start(web, null, null, "Upgrade");
    await sessions.start(repo("shop-api"), null, null, "Elsewhere");
    await coordinators.start(join(root, "shop-api"), PICKS);
    expect(await ask(id, { tool: "list_sessions" })).toEqual({
      type: "coordinated",
      ask: 3,
      value: {
        folders: [web],
        sessions: [
          {
            ...{
              id: sessions.linkOf(timeouts),
              name: "Payment timeouts",
              folder: tree,
              branch: "4211",
              state: "idle",
              task: null,
            },
            ...{ startedByYou: false, waits: [], done: false, checked: null, left: "nothing left to commit or push" },
          },
          {
            ...{
              id: sessions.linkOf(upgrade),
              name: "Upgrade",
              folder: web,
              branch: "main",
              state: "idle",
              task: null,
            },
            ...{ startedByYou: false, waits: [], done: false, checked: null, left: "nothing left to commit or push" },
          },
        ],
      },
    });

    const tests = { id: "b1", kind: "shell", description: "Run the tests", startedAt: 1 };
    const server = { ...tests, description: "Start the dev server", server: true as const };
    say(timeouts, { type: "background", tasks: [tests] });
    say(upgrade, { type: "background", tasks: [server] });
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: {
        sessions: [
          { state: "working", stillRuns: ["Run the tests"] },
          { state: "idle", stillRuns: ["Start the dev server"] },
        ],
      },
    });
    say(timeouts, { type: "background", tasks: [] });
    say(upgrade, { type: "background", tasks: [] });
    sessions.describe(timeouts, "Retry the payment");
    say(timeouts, { type: "turn" });
    cards.add(timeouts);
    say(upgrade, { type: "asked", asked: { question: "Which lockfile?", at: 1 } });
    sessions.markDone(upgrade, true);
    sessions.noteChecked(upgrade, { tests: "passed", count: 212 });
    sessions.noteWorkLeft(tree, null);
    sessions.noteWorkLeft(web, { commits: 2, files: 1 });
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: {
        sessions: [
          { state: "working", task: "Retry the payment", waits: ["card"], left: null },
          {
            ...{ state: "idle", waits: ["chat question"], done: true, checked: "212 tests passed after its last edit" },
            left: "2 commits not pushed, 1 file not committed",
          },
        ],
      },
    });
    say(timeouts, { type: "failed", error: "claude exited with code 137", tries: 1, gone: true });
    expect(sessions.list().find((s) => s.id === timeouts)?.state).toBe("running");
    expect(await ask(id, { tool: "read_session", id: sessions.linkOf(timeouts) })).toMatchObject({
      value: { state: "stopped" },
    });
    await sessions.stop(upgrade);
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: { sessions: [{ id: sessions.linkOf(timeouts) }, { id: sessions.linkOf(upgrade), state: "stopped" }] },
    });
  });

  it("says which phase of its plan a session runs, and that the next one waits for the person", async () => {
    const { sessions, plans, web, id, ask } = await working();
    const report = await sessions.start(web, null);
    const plan: PlanView = {
      ...{ file: "docs/plan.md", path: "/docs/plan.md", title: "Report export", handoffs: [], error: null, current: 2 },
      phases: ["PDF service", "Export button"].map((name, i) => ({ number: i + 1, name, done: i === 0 })),
    };
    plans.set(report, plan);
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: { sessions: [{ phase: "2 of 2, Export button" }] },
    });
    plans.set(report, { ...plan, current: 1, waits: true });
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: {
        sessions: [{ phase: "1 of 2, PDF service. The next phase waits until the person goes on with it" }],
      },
    });
  });

  it("says which session went on with the work of another, and nothing for the last one", async () => {
    const { sessions, web, id, ask } = await working();
    const first = await sessions.start(web, null);
    const handoff = { file: "/h.md", phase: 1, tokens: 1, from: "claude-1", at: 5 };
    const next = await sessions.start(web, null, null, "Phase 2", null, handoff);
    const said = await ask(id, { tool: "list_sessions" });
    expect(said).toMatchObject({
      value: { sessions: [{ id: sessions.linkOf(first), goesOnIn: sessions.linkOf(next) }, { name: "Phase 2" }] },
    });
    expect(JSON.stringify(said).match(/goesOnIn/g)).toHaveLength(1);
  });

  it("says which pull request a session has open, and nothing when it knows of none", async () => {
    const { sessions, web, id, ask } = await working();
    const report = await sessions.start(web, null);
    const pull = async () => {
      const said = await ask(id, { tool: "list_sessions" });
      const { sessions: all } =
        said && "value" in said ? (said.value as { sessions: { pull?: string }[] }) : { sessions: [] };
      expect(all).toHaveLength(1);
      return all[0]?.pull;
    };
    expect(await pull()).toBeUndefined();
    const out = { next: "open", others: 0, opens: true } as const;
    sessions.noteWayOut(report, out);
    expect(await pull()).toBeUndefined();
    const key = { host: "github", organization: "harbor", repositoryId: "501", id: 518 } as const;
    sessions.noteWayOut(report, { ...out, next: null, pull: { key, draft: true } });
    expect(await pull()).toBe("#518, a draft");
    sessions.noteWayOut(report, { ...out, next: null, pull: { key, draft: false } });
    expect(await pull()).toBe("#518, ready for review");
    // Merged since.
    sessions.noteWayOut(report, { ...out, next: null });
    expect(await pull()).toBeUndefined();
  });

  it("says in its list which session you left out on Landing", async () => {
    const { sessions, web, ask, id } = await working();
    const report = await sessions.start(web, null);
    const listed = async () => JSON.stringify(await ask(id, { tool: "list_sessions" }));
    expect(await listed()).not.toContain("leftOut");
    sessions.noteWayOut(report, { stays: "left-out", next: null, others: 0, opens: true });
    expect(await listed()).toContain('"leftOut":true');
  });

  it("still lists a session whose folder is gone, and says why it has no branch", async () => {
    const { sessions, web, id, ask } = await working();
    const tree = join(web, "trees", "4215");
    git(web, "worktree", "add", "-q", "-b", "4215", tree);
    await sessions.start(tree, null);
    rmSync(tree, { recursive: true });
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: { sessions: [{ folder: tree, branch: null, branchError: expect.any(String) }] },
    });
  });

  it("keeps a session of a worktree that was removed outside MoonVane, and says so, also after a restart", async () => {
    const { sessions, worktrees, notes, web, id, ask, forked } = await working();
    const [made] = await worktrees.make([{ name: "#4215", branch: "lanes/4215-export", folder: web }], () => undefined);
    const cwd = made?.folder ?? "";
    const started = await sessions.startFor(id, cwd, "#4215 Report export", "Build it.");
    const link = sessions.linkOf(started);
    git(cwd, "commit", "-q", "--allow-empty", "-m", "Add the export");
    forked.get(started)?.say({ type: "session", id: CLAUDE });
    git(web, "worktree", "remove", "--force", cwd);
    sessions.stopGone();
    // Git can take a folder away for a moment.
    expect(forked.get(started)?.killed).toBe(false);
    await vi.waitFor(() => expect(forked.get(started)?.killed).toBe(true), { timeout: GONE_MS * 2 });
    forked.get(started)?.emit("exit", 0);
    const told = { id: link, branch: "lanes/4215-export", state: "stopped", left: null };
    const its = async (asker: string) => {
      const said = (await ask(asker, { tool: "list_sessions" })) as unknown as {
        value: { sessions: { id: string }[] };
      };
      return said.value.sessions.find((s) => s.id === link);
    };
    await vi.waitFor(async () => expect(await its(id)).toMatchObject(told));
    expect(await its(id)).toHaveProperty("folderGone", expect.stringContaining("Make the folder again"));

    await ask(id, { tool: "write_note", subject: "Exports", line: "They go in csv.", session: link });
    expect(notes.of(web).subjects).toMatchObject([{ name: "Exports" }]);

    const saved = sessions.open();
    for (const s of sessions.list()) await sessions.archive(s.id);
    const back = sessions.bringBack(saved);
    const again = back.find((s) => s.cwd === cwd);
    await expect(again?.ready).rejects.toThrow("The session's folder is gone.");
    const [asker] = back;
    forked.get(asker?.id ?? "")?.say({ type: "ready" });
    await vi.waitFor(() =>
      expect(sessions.list().find((s) => s.cwd === cwd)).toMatchObject({
        folderGone: { atLaunch: true, lost: { commits: 1, place: expect.stringMatching(/^worktrees\/shop-web-/) } },
        ...{ branch: { name: "lanes/4215-export", pushed: false }, worktreeOf: { checkout: web } },
      }),
    );
    expect(await its(asker?.id ?? "")).toMatchObject(told);

    await worktrees.makeAgain(cwd, { checkout: web, folders: async () => [] });
    void sessions.restart(again?.id ?? "");
    forked.get(again?.id ?? "")?.say({ type: "ready" });
    expect(forked.get(again?.id ?? "")?.posted).toContainEqual(
      expect.objectContaining({
        type: "context",
        text: expect.stringContaining("hadn't committed are most likely lost"),
      }),
    );
    expect(sessions.list().find((s) => s.cwd === cwd)).not.toHaveProperty("folderGone");
    expect(String(git(cwd, "log", "-1", "--format=%s")).trim()).toBe("Add the export");
  });

  describe("at a launch after its sessions' worktrees were removed", () => {
    /** The coordinator starts a session in `cwd`, which commits there and is read as clean. */
    async function built({ sessions, id, forked }: Awaited<ReturnType<typeof working>>, cwd: string) {
      const one = await sessions.startFor(id, cwd, basename(cwd), "Build it.");
      const said = [{ type: "session", id: CLAUDE }, { type: "work" }, { type: "turn" }, { type: "idle" }] as const;
      for (const msg of said) forked.get(one)?.say(msg);
      git(cwd, "commit", "-q", "--allow-empty", "-m", "Add the export");
      sessions.noteBranch(cwd, await branchIn(cwd));
      sessions.noteWorkLeft(cwd, { commits: 1, files: 0 });
      return one;
    }

    /** Two such sessions, whose worktrees were removed as MoonVane closed; `last` is done before that. */
    async function removed(last: (h: Awaited<ReturnType<typeof working>>, ids: string[], cwds: string[]) => void) {
      const h = await working();
      const { sessions, worktrees, web } = h;
      const wanted = ["4211", "4215"].map((n) => ({ name: `#${n}`, branch: `lanes/${n}`, folder: web }));
      const cwds = (await worktrees.make(wanted, () => undefined)).map((m) => m.folder);
      const ids: string[] = [];
      for (const cwd of cwds) ids.push(await built(h, cwd));
      last(h, ids, cwds);
      const saved = sessions.open();
      for (const s of sessions.list()) await sessions.archive(s.id);
      for (const cwd of cwds) git(web, "worktree", "remove", "--force", cwd);
      const back = sessions.bringBack(saved).filter((s) => cwds.includes(s.cwd));
      // Each test looks at them when it gets there.
      for (const { ready } of back) ready.catch(() => undefined);
      const now = (cwd: string | undefined) => sessions.list().find((s) => s.cwd === cwd);
      return { ...h, cwds, back, now };
    }

    it("makes each again from its branch, starts the session there, and says that nothing was lost", async () => {
      const { sessions, cwds, back, now, forked } = await removed(() => undefined);
      // Until then nothing reads the folder, which would keep that it isn't there.
      for (const cwd of cwds) expect(sessions.list().filter((s) => s.cwd === cwd && hasWork(s))).toEqual([]);
      await vi.waitFor(() => expect(back.every((s) => forked.has(s.id))).toBe(true));
      for (const { id } of back) forked.get(id)?.say({ type: "ready" });
      await Promise.all(back.map((s) => s.ready));
      for (const cwd of cwds) {
        expect(now(cwd)).toMatchObject({ state: "running", folderBack: true });
        expect(now(cwd)).not.toHaveProperty("folderGone");
        expect(sessions.list().filter((s) => s.cwd === cwd && hasWork(s))).toHaveLength(1);
        expect(String(git(cwd, "log", "-1", "--format=%s")).trim()).toBe("Add the export");
      }
      const first = forked.get(back[0]?.id ?? "");
      const told = first?.posted.flatMap((m) => (m.type === "context" && m.id === "folder" ? [m.text] : []));
      expect(told).toEqual([expect.stringContaining("Your commits are there.")]);
      first?.say({ type: "work" });
      expect(now(back[0]?.cwd)).not.toHaveProperty("folderBack");
    });

    it("leaves one to you that had something uncommitted, or that Claude worked in since that was read", async () => {
      const { back, now, forked } = await removed(({ sessions, forked: its }, [, second = ""], [first = ""]) => {
        sessions.noteWorkLeft(first, { commits: 1, files: 2 });
        its.get(second)?.say({ type: "work" });
        its.get(second)?.say({ type: "turn" });
      });
      for (const { ready, cwd, id } of back) {
        await expect(ready).rejects.toThrow("The session's folder is gone.");
        expect(forked.has(id)).toBe(false);
        await vi.waitFor(() =>
          expect(now(cwd)).toMatchObject({ folderGone: { atLaunch: true, lost: { commits: 1 } } }),
        );
      }
    });

    it("counts a folder as clean only with all that worked there since, on a branch, and until it goes", async () => {
      const h = await working();
      const { sessions, forked, web } = h;
      const cwd = join(root, "lanes");
      git(web, "worktree", "add", "-q", "-b", "lanes/7", cwd);
      const one = await built(h, cwd);
      const cleanIn = () => sessions.open().flatMap((s) => (s.cwd === cwd && s.clean ? [s.clean] : []));
      const read = async () => {
        sessions.noteBranch(cwd, await branchIn(cwd));
        sessions.noteWorkLeft(cwd, { commits: 1, files: 0 });
      };
      expect(cleanIn()).toEqual(["lanes/7"]);
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 1000 });
      try {
        // As with `! npm run format`, which is no turn.
        forked.get(one)?.say({ type: "work" });
        const during = Date.now();
        vi.advanceTimersByTime(1000);
        forked.get(one)?.say({ type: "idle" });
        sessions.noteWorkLeft(cwd, { commits: 1, files: 0 }, during);
        expect(cleanIn()).toEqual([]);
        await read();
        expect(cleanIn()).toEqual(["lanes/7"]);

        const tasks = [{ id: "a1", kind: "agent", description: "Look through the exports", startedAt: 0 }];
        forked.get(one)?.say({ type: "background", tasks });
        expect(cleanIn()).toEqual([]);
        vi.advanceTimersByTime(1000);
        forked.get(one)?.say({ type: "background", tasks: [] });
        expect(cleanIn()).toEqual([]);

        const other = await built(h, cwd);
        expect(cleanIn()).toEqual(["lanes/7", "lanes/7"]);
        forked.get(other)?.say({ type: "work" });
        expect(cleanIn()).toEqual([]);
        forked.get(other)?.say({ type: "idle" });

        git(cwd, "checkout", "-q", "--detach");
        await read();
        expect(cleanIn()).toEqual([]);
        git(cwd, "checkout", "-q", "lanes/7");
        await read();
        expect(cleanIn()).toEqual(["lanes/7", "lanes/7"]);
        git(web, "worktree", "remove", "--force", cwd);
        sessions.stopGone();
        await vi.waitFor(() => expect(sessions.list().filter((s) => s.cwd === cwd && s.folderGone)).toHaveLength(2), {
          timeout: GONE_MS + 2000,
        });
        expect(cleanIn()).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("says that the folder is gone of one whose branch is gone too, and brings the other back", async () => {
      const { sessions, worktrees, web, cwds, forked } = await removed(() => undefined);
      // As the launch after that one finds them.
      await vi.waitFor(() => expect(cwds.every((cwd) => existsSync(join(cwd, "README.md")))).toBe(true));
      await worktrees.bringBack(cwds[0] ?? "");
      const saved = sessions.open();
      expect(saved.filter((s) => s.clean)).toHaveLength(2);
      for (const s of sessions.list()) await sessions.archive(s.id);
      for (const cwd of cwds) git(web, "worktree", "remove", "--force", cwd);
      git(web, "branch", "-D", "lanes/4211");
      const [one, two] = sessions.bringBack(saved).filter((s) => cwds.includes(s.cwd));
      await expect(one?.ready).rejects.toThrow("The session's folder is gone.");
      expect(sessions.list().find((s) => s.id === one?.id)).toMatchObject({ folderGone: { atLaunch: true } });
      await vi.waitFor(() => expect(forked.has(two?.id ?? "")).toBe(true));
    });

    it("starts none that you archived while its folder was being made", async () => {
      const { sessions, back, forked } = await removed(() => undefined);
      const [one, two] = back;
      await sessions.archive(one?.id ?? "");
      await expect(one?.ready).rejects.toThrow();
      expect(forked.has(one?.id ?? "")).toBe(false);
      await vi.waitFor(() => expect(forked.has(two?.id ?? "")).toBe(true));
    });
  });

  it("starts, restarts and stops no session, whatever the coordinator calls and whatever the session says", async () => {
    const web = repo("shop-web");
    const { sessions, coordinators, forked, ask, say } = setup();
    const id = await coordinators.start(web, PICKS);
    const running = await sessions.startFor(id, web, "#4211 Date filter", "Fix it.");
    const stopped = await sessions.startFor(id, web, "#4215 Report export", "Build it.");
    forked.get(stopped)?.emit("exit", 137);
    const before = [...forked.values()];
    const link = sessions.linkOf(stopped);
    const again = { name: "#4215 again", branch: "lanes/4215-again", brief: "Start it.", owns: "reports", folder: web };
    await ask(id, { tool: "list_sessions" });
    await ask(id, { tool: "read_session", id: link });
    void coordinators.answer(id, 4, { tool: "start_sessions", sessions: [again] });
    // Nor is a call it made up one that main takes.
    for (const tool of ["restart_session", "start_session", "stop_session"]) {
      expect(hostMsgOf({ type: "coordinate", ask: 5, call: { tool, id: link } })).toBeNull();
      say(id, { type: "coordinate", ask: 5, call: { tool, id: link } });
    }
    // Long enough for a start or a stop to have reached the sessions.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sessions.list().map((s) => s.state)).toEqual(["running", "running", "stopped"]);
    expect([...forked.values()]).toEqual(before);
    expect(forked.get(running)?.killed).toBe(false);
  });

  it("pushes nothing, whatever the coordinator calls, with a session that is done and has commits", async () => {
    const web = repo("shop-web");
    const origin = join(root, "origin.git");
    git(root, "clone", "-q", "--bare", web, origin);
    git(web, "remote", "add", "origin", origin);
    const { sessions, coordinators, ask, say } = setup();
    const id = await coordinators.start(web, PICKS);
    const tree = join(root, "filter");
    git(web, "worktree", "add", "-q", "-b", "filter", tree);
    git(tree, "commit", "-q", "--allow-empty", "-m", "Filter");
    const its = await sessions.startFor(id, tree, "#4211 Date filter", "Fix it.");
    sessions.markDone(its, true);
    const link = sessions.linkOf(its);
    const refs = () => String(git(origin, "for-each-ref"));
    const before = refs();
    const PUSH = "Push it in this order";
    // One call of each tool there is: a new one doesn't typecheck until it is here.
    const calls: Record<CoordinateCall["tool"], CoordinateCall> = {
      list_sessions: { tool: "list_sessions" },
      catch_up: { tool: "catch_up" },
      read_session: { tool: "read_session", id: link },
      note_word: { tool: "note_word", quote: PUSH },
      list_words: { tool: "list_words" },
      message_session: { tool: "message_session", session: link, text: PUSH, summary: PUSH, word: PUSH },
      pass_on: { tool: "pass_on", session: link, question: PUSH, why: PUSH, rule: "" },
      write_note: { tool: "write_note", subject: "Push", line: PUSH, session: link },
      read_notes: { tool: "read_notes" },
      ask_user: { tool: "ask_user", card: PUSH },
      start_sessions: {
        tool: "start_sessions",
        sessions: [{ name: PUSH, brief: PUSH, branch: "lanes/push", owns: ".", folder: web }],
      },
    };
    // The last waits for you, so its answer never comes here.
    const { start_sessions, ...answered } = calls;
    for (const call of Object.values(answered)) await ask(id, call);
    void coordinators.answer(id, 4, start_sessions);
    // Nor is a call it made up one that main takes.
    for (const tool of ["push", "coordinator:push"]) {
      expect(hostMsgOf({ type: "coordinate", ask: 5, call: { tool, id } })).toBeNull();
      say(id, { type: "coordinate", ask: 5, call: { tool, id } });
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(refs()).toBe(before);
  });

  it("tells it with a message how the sessions stand now and what it hasn't heard", async () => {
    const { id, ask } = await working();
    const listed = await ask(id, { tool: "list_sessions" });
    const now = listed?.type === "coordinated" && "value" in listed ? listed.value : null;
    expect(await ask(id, { tool: "catch_up" })).toMatchObject({ value: { news: "09:30 #4211 is pushed", now } });
  });

  it("reads one session with its last answer, cut when it is long", async () => {
    const { sessions, web, id, said, conversation, say, ask } = await working();
    const other = await sessions.start(web, null, null, "Upgrade");
    const read = { tool: "read_session", id: sessions.linkOf(other) } as const;
    expect(await ask(id, read)).toMatchObject({ value: { id: read.id, name: "Upgrade", lastAnswer: null } });
    expect(conversation).not.toHaveBeenCalled();

    say(other, { type: "session", id: CLAUDE });
    said.push(message("user", "Upgrade it"), message("assistant", "Looking.", "The upgrade is in.\n\nTests pass."));
    said.push(message("user", "Thanks"));
    expect(await ask(id, read)).toMatchObject({ value: { lastAnswer: "The upgrade is in.\n\nTests pass." } });
    expect(conversation).toHaveBeenCalledWith(CLAUDE);

    said.push(message("assistant", "a".repeat(5000)));
    expect(await ask(id, read)).toMatchObject({ value: { lastAnswer: `${"a".repeat(3999)}…` } });

    conversation.mockRejectedValueOnce(new Error("The transcript is gone"));
    expect(await ask(id, read)).toEqual({ type: "coordinated", ask: 3, error: "The transcript is gone" });
  });

  it("reads a session's last report, cut when it is long, and none it was refused", async () => {
    const { sessions, web, id, said, say, ask } = await working();
    const other = await sessions.start(web, null, null, "Upgrade");
    const read = { tool: "read_session", id: sessions.linkOf(other) } as const;
    say(other, { type: "session", id: CLAUDE });
    said.push(message("user", "Upgrade it"), message("assistant", "Done."));
    expect(await ask(id, read)).toMatchObject({ value: { lastReport: null } });

    const asks = { question: "Change both?", answers: ["Yes"] };
    const reported = (done: string): UIMessage => {
      const input = { done, left: "The lockfile", learned: "", asks };
      const call = { type: "tool-call", id: done, name: REPORT_TOOL, arguments: "", input } as const;
      return { id: done, role: "assistant", parts: [{ ...call, state: "input-complete" }] };
    };
    said.push(reported("The manifest"), message("user", "Go on"), reported("b".repeat(5000)), reported(""));
    said.push(message("user", "Thanks"), message("assistant", "Any time."));
    expect(await ask(id, read)).toMatchObject({
      value: { lastReport: { done: `${"b".repeat(3999)}…`, left: "The lockfile", learned: "", asks } },
    });
  });

  it("refuses a session outside its repository as it does an unknown one or its id in this launch, and any asker but a coordinator", async () => {
    const { sessions, web, id, conversation, say, ask } = await working();
    const elsewhere = await sessions.start(repo("shop-api"), null);
    say(elsewhere, { type: "session", id: CLAUDE });
    const own = await sessions.start(web, null);
    for (const other of [sessions.linkOf(elsewhere), "99", sessions.linkOf(id), own])
      expect(await ask(id, { tool: "read_session", id: other })).toEqual({
        ...{ type: "coordinated", ask: 3 },
        error: `No open session ${other} in this repository.`,
      });
    expect(conversation).not.toHaveBeenCalled();
    const ordinary = await sessions.start(web, null);
    expect(await ask(ordinary, { tool: "list_sessions" })).toEqual({
      ...{ type: "coordinated", ask: 3 },
      error: "Only a coordinator has these tools.",
    });
  });
});

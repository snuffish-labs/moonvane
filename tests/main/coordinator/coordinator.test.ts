import { execFileSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MainMsg } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Coordinators } from "../../../src/main/coordinator/coordinator.js";
import { type SessionProcess, Sessions } from "../../../src/main/sessions/sessions.js";

/** A session's host process, which is ready at once: what crosses the process boundary is faked, nothing else. */
class FakeProcess extends EventEmitter implements SessionProcess {
  stdout = null;
  stderr = null;
  posted: MainMsg[] = [];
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
  const sessions: Sessions = new Sessions(
    (_cwd, _start, id) => {
      const p = new FakeProcess();
      forked.set(id, p);
      return p;
    },
    { forked: () => {}, changed: () => {}, died: () => {} },
    {
      isTeammates: () => false,
      mayRead: () => true,
      reviewContext: () => null,
      branchOf: () => null,
      branchNews: async () => null,
    },
  );
  const conversation = vi.fn(async () => said);
  const coordinators = new Coordinators({
    sessions: () => sessions,
    nameOf: (id) => sessions.list().find((s) => s.id === id)?.title ?? "untitled",
    cardWaits: (id) => cards.has(id),
    conversation,
  });
  const say = (id: string, msg: object) => forked.get(id)?.say(msg);
  /** What session `id` hears back when it calls a tool. */
  const ask = async (id: string, call: Parameters<Coordinators["answer"]>[2]) => {
    await coordinators.answer(id, 3, call);
    return forked.get(id)?.posted.at(-1);
  };
  return { sessions, coordinators, forked, said, cards, conversation, say, ask };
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
    expect(await coordinators.start(web, { mode: "plan", model: "haiku" })).toBe(id);
    const link = join(root, "link");
    symlinkSync(web, link);
    expect(await coordinators.start(link, PICKS)).toBe(id);
    // The second start changes nothing of what the first one's sessions start with.
    expect(sessions.list()).toMatchObject([
      { id, cwd: web, title: "Coordinator · shop-web", coordinator: { mode: "auto", model: "opus" } },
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
        sessions: [
          {
            ...{ id: timeouts, name: "Payment timeouts", folder: tree, branch: "4211", state: "idle", task: null },
            ...{ waits: [], done: false, checked: null },
          },
          {
            ...{ id: upgrade, name: "Upgrade", folder: web, branch: "main", state: "idle", task: null },
            ...{ waits: [], done: false, checked: null },
          },
        ],
      },
    });

    sessions.describe(timeouts, "Retry the payment");
    say(timeouts, { type: "turn" });
    cards.add(timeouts);
    say(upgrade, { type: "asked", asked: { question: "Which lockfile?", at: 1 } });
    sessions.markDone(upgrade, true);
    sessions.noteChecked(upgrade, { tests: "passed", count: 212 });
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: {
        sessions: [
          { state: "working", task: "Retry the payment", waits: ["card"] },
          { state: "idle", waits: ["chat question"], done: true, checked: "212 tests passed after its last edit" },
        ],
      },
    });
    await sessions.stop(upgrade);
    expect(await ask(id, { tool: "list_sessions" })).toMatchObject({
      value: { sessions: [{ id: timeouts }, { id: upgrade, state: "stopped" }] },
    });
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

  it("reads one session with its last answer, cut when it is long", async () => {
    const { sessions, web, id, said, conversation, say, ask } = await working();
    const other = await sessions.start(web, null, null, "Upgrade");
    const read = { tool: "read_session", id: other } as const;
    expect(await ask(id, read)).toMatchObject({ value: { id: other, name: "Upgrade", lastAnswer: null } });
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

  it("refuses a session outside its repository as it does an unknown one, and any asker but a coordinator", async () => {
    const { sessions, web, id, conversation, say, ask } = await working();
    const elsewhere = await sessions.start(repo("shop-api"), null);
    say(elsewhere, { type: "session", id: CLAUDE });
    for (const other of [elsewhere, "99", id])
      expect(await ask(id, { tool: "read_session", id: other })).toEqual({
        ...{ type: "coordinated", ask: 3 },
        error: `No open session ${other} in this repository.`,
      });
    expect(conversation).not.toHaveBeenCalled();
    const ordinary = await sessions.start(web, null);
    expect(await ask(ordinary, { tool: "list_sessions" })).toEqual({
      ...{ type: "coordinated", ask: 3 },
      error: "Only a coordinator can ask about other sessions.",
    });
  });
});

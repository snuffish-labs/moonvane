// The coordinators (decision 0071): one session per repository that plans and watches the repository's other sessions.
// Starts them, and answers what their tools ask from what main already holds. No Electron import, so tests drive it
// directly.

import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { git } from "@moonvane/core/diff";
import type { CoordinateCall } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { Checked } from "../../shared/test-runs.js";
import { onDisk, repositoryIn, repositoryOf } from "../sessions/repository.js";
import { inGit } from "../sessions/session-folder.js";
import type { SessionInfo, Sessions, StartsWith } from "../sessions/sessions.js";
import type { Worktrees } from "./worktrees.js";

/** Characters of a session's last answer `read_session` returns. */
const LAST_ANSWER = 4000;

type CoordinatorsDeps = {
  /** Null until main has made them. */
  sessions: () => Pick<
    Sessions,
    "list" | "start" | "startFor" | "ensureRunning" | "send" | "working" | "claudeSession"
  > | null;
  /** The name the window shows a session under. */
  nameOf: (id: string) => string;
  /** Whether a card or screen in the session waits for the user. */
  cardWaits: (id: string) => boolean;
  /** The messages of a Claude Code session, as stored on disk. */
  conversation: (claudeSession: string) => Promise<UIMessage[]>;
  /** Makes the worktrees of the sessions it starts. */
  worktrees: Pick<Worktrees, "make">;
};

/** A session to start: its name, the coordinator's folder and the branch it gets. */
type NewSession = { name: string; folder: string; branch: string };

/** A session that was started, in the worktree `folder`; or why it didn't run, though its row and worktree are there. */
type StartedSession = NewSession & ({ id: string } | { error: string });

/** One session as a coordinator's tools return it. */
type SessionNow = {
  id: string;
  name: string;
  folder: string;
  /** Whether the coordinator that asks started it. */
  startedByYou: boolean;
  /** Null outside git, and on a detached HEAD. */
  branch: string | null;
  /** Why the branch couldn't be read; absent when it could. */
  branchError?: string;
  state: "starting" | "working" | "idle" | "stopped";
  /** What it is about; null before its first turn. */
  task: string | null;
  /** What of it waits for the user. A card says only that it waits: what an approval would run is the user's to read. */
  waits: ("card" | "chat question")[];
  done: boolean;
  /** How a done session's work was checked; null when it isn't done, or edited nothing. */
  checked: string | null;
};

/**
 * Where `folder`'s coordinator runs: the repository's own folder, since a worktree goes once its branch has landed.
 * `folder` itself outside git, and where that folder has no files to read: a bare repository, or the clone MoonVane
 * keeps the worktrees of a pull request in.
 */
function homeOf(folder: string): string {
  const root = repositoryOf(folder);
  const checkedOut = existsSync(join(root, ".git")) && readdirSync(root).some((name) => name !== ".git");
  return checkedOut ? root : folder;
}

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

function checkedWords(checked: Checked): string {
  if (checked.tests === "passed") return `${checked.count} tests passed after its last edit`;
  if (checked.tests === "failed") return "its last test run failed";
  if (checked.tests === "ran") return "tests ran after its last edit, and their output doesn't say how they went";
  return "no tests ran after its last edit";
}

/** Claude's last words in a stored conversation, cut to `LAST_ANSWER`; null when it has said nothing. */
function lastAnswerOf(messages: readonly UIMessage[]): string | null {
  const text = messages
    .filter((m) => m.role === "assistant")
    .flatMap((m) => m.parts.flatMap((p) => (p.type === "text" && p.content.trim() ? [p.content.trim()] : [])))
    .at(-1);
  if (text === undefined) return null;
  return text.length > LAST_ANSWER ? `${text.slice(0, LAST_ANSWER - 1)}…` : text;
}

export class Coordinators {
  #deps: CoordinatorsDeps;

  constructor(deps: CoordinatorsDeps) {
    this.#deps = deps;
  }

  /** The coordinator of the repository `folder` is in; null while it has none. */
  of(folder: string): SessionInfo | null {
    const repository = repositoryIn(folder);
    return (
      this.#sessions()
        .list()
        .find((s) => s.coordinator && repositoryIn(s.cwd) === repository) ?? null
    );
  }

  /**
   * The id of the coordinator of `folder`'s repository, once it runs: the one it has, which keeps what its sessions
   * start with, or a new one whose sessions start with `startsWith`.
   */
  async start(folder: string, startsWith: StartsWith): Promise<string> {
    const open = this.of(folder);
    if (!open) {
      const cwd = homeOf(folder);
      return this.#sessions().start(cwd, null, null, `Coordinator · ${basename(cwd)}`, null, null, null, startsWith);
    }
    try {
      await this.#sessions().ensureRunning(open.id);
      return open.id;
    } catch (err) {
      if (this.of(folder)?.id === open.id) throw err;
    }
    // It was being archived: the message is for a new one.
    return this.start(folder, startsWith);
  }

  /**
   * Starts a session for coordinator `id` in a new worktree for each of `wanted`, in their order, in the Mode and on
   * the Model kept with it. Rejects, with nothing made or started, when one of them can't have its worktree, or the
   * coordinator is archived before they are made. One whose process then fails doesn't stop the others: it stays in the list, where Restart tries again.
   */
  async startSessions(id: string, wanted: readonly NewSession[]): Promise<StartedSession[]> {
    const { cwd } = this.#coordinator(id);
    const elsewhere = wanted.find((w) => onDisk(w.folder) !== onDisk(cwd));
    if (elsewhere) throw new Error(`${elsewhere.name}: ${elsewhere.folder} isn't this coordinator's folder.`);
    const folders = await this.#deps.worktrees.make(wanted, () => {
      if (
        !this.#sessions()
          .list()
          .some((s) => s.id === id)
      )
        throw new Error("The coordinator was archived meanwhile, so nothing started.");
    });
    return Promise.all(
      folders.map(async ({ name, branch, folder }) => {
        const started = await this.#sessions()
          .startFor(id, folder, name)
          .then(
            (session) => ({ id: session }),
            (err: unknown) => ({ error: errorOf(err) }),
          );
        return { name, folder, branch, ...started };
      }),
    );
  }

  /** Answers call `ask` of session `id`, with why when it can't: the call waits for one or the other. */
  async answer(id: string, ask: number, call: CoordinateCall): Promise<void> {
    const answer = await this.#call(id, call).then(
      (value) => ({ value }),
      (err: unknown) => ({ error: errorOf(err) }),
    );
    this.#sessions().send(id, { type: "coordinated", ask, ...answer });
  }

  async #call(id: string, call: CoordinateCall): Promise<Record<string, unknown>> {
    const repository = repositoryIn(this.#coordinator(id).cwd);
    const others = this.#sessions()
      .list()
      .filter((s) => s.id !== id && repositoryIn(s.cwd) === repository);
    if (call.tool === "list_sessions") return { sessions: await Promise.all(others.map((s) => this.#now(s, id))) };
    const session = others.find((s) => s.id === call.id);
    // The same words for one that is elsewhere: another repository's sessions are none of its business.
    if (!session) throw new Error(`No open session ${call.id} in this repository.`);
    const claude = this.#sessions().claudeSession(session.id);
    const messages = claude === null ? [] : await this.#deps.conversation(claude);
    return { ...(await this.#now(session, id)), lastAnswer: lastAnswerOf(messages) };
  }

  /** Session `id`, when it is a coordinator: no other may use its tools. */
  #coordinator(id: string): SessionInfo {
    const asker = this.#sessions()
      .list()
      .find((s) => s.id === id);
    if (!asker?.coordinator) throw new Error("Only a coordinator can ask about other sessions.");
    return asker;
  }

  async #now(s: SessionInfo, asker: string): Promise<SessionNow> {
    const working = this.#sessions().working(s.id);
    return {
      id: s.id,
      name: this.#deps.nameOf(s.id),
      folder: s.cwd,
      startedByYou: s.startedBy === asker,
      ...(await branchOf(s.cwd)),
      state: s.state === "running" ? (working ? "working" : "idle") : s.state,
      task: s.task ?? null,
      waits: [
        ...(this.#deps.cardWaits(s.id) ? (["card"] as const) : []),
        ...(s.asked ? (["chat question"] as const) : []),
      ],
      done: s.done === true,
      checked: s.done && s.checked ? checkedWords(s.checked) : null,
    };
  }

  #sessions() {
    const sessions = this.#deps.sessions();
    if (!sessions) throw new Error("Sessions are not ready yet");
    return sessions;
  }
}

/** The branch checked out in `cwd`. A folder git can't read, such as a removed worktree, still leaves the rest to tell. */
async function branchOf(cwd: string): Promise<Pick<SessionNow, "branch" | "branchError">> {
  if (!inGit(cwd)) return { branch: null };
  return git(cwd, ["branch", "--show-current"]).then(
    (out) => ({ branch: out.trim() || null }),
    (err: unknown) => ({ branch: null, branchError: errorOf(err) }),
  );
}

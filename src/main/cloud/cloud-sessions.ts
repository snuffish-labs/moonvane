// The cloud sessions MoonVane opened on claude.ai (decision 1546), kept in the profile so their rows outlive a launch.
// A row is saved before the browser opens: MoonVane never hears from claude.ai whether the task was sent. No Electron
// import, so tests run against real temp folders.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { cloudLink } from "./cloud-start.js";

/** One cloud session's row: what MoonVane filled in on claude.ai, and where its work will show on GitHub. */
export type CloudSession = {
  id: string;
  /** The task's first line, which names its row and its pull request. */
  name: string;
  /** What you asked for, as you wrote it. */
  task: string;
  /** `owner/name` on GitHub. */
  repository: string;
  /** The folder on this computer it was opened from, whose clone reads the branch and takes the work home. */
  folder: string;
  /** The branch the brief asks Claude to push to, which the row follows. */
  branch: string;
  /** The branch it starts from, GitHub's default; null where the clone didn't know it. */
  from: string | null;
  openedAt: number;
};

const NAME_MAX = 70;
const SLUG_WORDS = 5;
const SLUG_MAX = 40;

/** A task's first line, cut to a title's length: the row's name, and its pull request's title. */
function cloudName(task: string): string {
  const line = task.trim().split("\n")[0]?.trim() ?? "";
  return line.length > NAME_MAX ? `${line.slice(0, NAME_MAX - 1).trimEnd()}…` : line;
}

/** A branch for a task under `claude/`, from its first words, which none of `taken` has. */
export function cloudBranch(task: string, taken: readonly string[]): string {
  const words = cloudName(task)
    // An å is an a with a ring, which goes.
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  const slug = words.slice(0, SLUG_WORDS).join("-").slice(0, SLUG_MAX).replace(/-+$/, "") || "task";
  const free = (n: number) => `claude/${slug}${n === 1 ? "" : `-${n}`}`;
  let n = 1;
  while (taken.includes(free(n))) n++;
  return free(n);
}

/**
 * The task as claude.ai gets it: your words, then how to report. MoonVane follows the session from GitHub alone, so
 * the brief asks for a branch it knows, an early draft pull request and a comment whenever Claude waits or is done.
 */
function cloudTask(session: Pick<CloudSession, "name" | "task" | "branch">): string {
  return [
    session.task.trim(),
    "",
    "How to report. I follow this session from its pull request on GitHub, not from this chat.",
    `1. Work on the branch ${session.branch}. Push your first commit to it early.`,
    `2. With the first push, open a draft pull request from that branch, titled "${session.name}".`,
    '3. Before you stop to ask me anything or wait for me, first comment on the pull request. Start the comment with the line "MoonVane: asks you", then the question.',
    '4. When the work is done, comment on the pull request. Start the comment with the line "MoonVane: done", then one sentence on the result.',
    "5. If the repository is public, keep private details out of the pull request and its comments.",
  ].join("\n");
}

/** The link that opens claude.ai with a saved session's task and brief filled in; throws on a task too long for it. */
export const cloudSessionLink = (session: CloudSession) => cloudLink(session.repository, cloudTask(session));

function sessionOf(v: unknown): CloudSession {
  const { id, name, task, repository, folder, branch, from, openedAt } = isObject(v) ? v : {};
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof task !== "string" ||
    typeof repository !== "string" ||
    typeof folder !== "string" ||
    typeof branch !== "string" ||
    (from !== null && typeof from !== "string") ||
    typeof openedAt !== "number"
  )
    throw new Error(
      "A cloud session needs an id, a name, a task, a repository, a folder, a branch, where it started and when",
    );
  return { id, name, task, repository, folder, branch, from, openedAt };
}

export type CloudSessionsDeps = {
  file: string;
  /** A fresh id for a row. */
  newId: () => string;
  now: () => number;
  onChange: (sessions: CloudSession[]) => void;
};

/** Owns the rows and their file. `read()` once at launch, before anything is added. */
export class CloudSessions {
  private sessions: CloudSession[] = [];
  private last: Promise<unknown> = Promise.resolve();
  /** Why the file couldn't be read: nothing is saved over rows that aren't shown. */
  private unread: string | null = null;

  constructor(private readonly deps: CloudSessionsDeps) {}

  /** Brings back the rows of the last launch; rejects on a file that isn't theirs, naming it. */
  async read(): Promise<void> {
    this.unread = null;
    try {
      const saved = await readJsonFile(this.deps.file);
      if (saved === undefined) return;
      if (!isObject(saved) || !Array.isArray(saved.sessions))
        throw new Error(`${this.deps.file}: expected { "sessions": [...] }`);
      this.sessions = saved.sessions.map(sessionOf);
    } catch (err) {
      this.unread = err instanceof Error ? err.message : String(err);
      throw err;
    }
    this.deps.onChange(this.list());
  }

  /** Newest first. */
  list(): CloudSession[] {
    return [...this.sessions];
  }

  get(id: string): CloudSession {
    const session = this.sessions.find((s) => s.id === id);
    if (!session) throw new Error(`No cloud session ${id}`);
    return session;
  }

  /**
   * Saves a row for `task` on `repository`, on a branch that no row has and that isn't among `pushed`, the branches
   * already on GitHub. Resolves once it is in the file.
   */
  add(
    start: Pick<CloudSession, "repository" | "folder" | "from">,
    task: string,
    pushed: readonly string[],
  ): Promise<CloudSession> {
    return this.change(async () => {
      const rows = this.sessions.filter((s) => s.repository === start.repository).map((s) => s.branch);
      const branch = cloudBranch(task, [...rows, ...pushed]);
      const session = {
        ...{ id: this.deps.newId(), name: cloudName(task), task: task.trim() },
        ...{ ...start, branch, openedAt: this.deps.now() },
      };
      await this.save([session, ...this.sessions]);
      return session;
    });
  }

  /** Takes a row away. The session on claude.ai and its branch stay as they are. */
  remove(id: string): Promise<void> {
    return this.change(async () => {
      this.get(id);
      await this.save(this.sessions.filter((s) => s.id !== id));
    });
  }

  /** One change at a time, so each starts from the rows the one before left. */
  private change<T>(how: () => Promise<T>): Promise<T> {
    // A change that failed was told to whoever asked for it.
    const next = this.last
      .catch(() => undefined)
      .then(() => {
        if (this.unread !== null)
          throw new Error(`The saved cloud sessions couldn't be read, so nothing is saved over them: ${this.unread}`);
        return how();
      });
    this.last = next;
    return next;
  }

  /** The file first: a row that shows is a row the next launch has. */
  private async save(next: CloudSession[]): Promise<void> {
    await writeJsonAtomic(this.deps.file, { sessions: next });
    this.sessions = next;
    this.deps.onChange(this.list());
  }
}

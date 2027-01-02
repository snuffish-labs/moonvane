// A session of your own server that goes on here (plan SV9): its work in a new worktree of your clone, its conversation
// where Claude Code finds it, and only then does it end on the server. No Electron import, so tests use a real host.

import { existsSync } from "node:fs";
import { type Carried, carriedOf, keptBeside, settle } from "@moonvane/core/carried";
import { isObject } from "@moonvane/core/json-file";
import {
  EFFORT_LEVELS,
  type EffortLevel,
  isProviderId,
  type PermissionMode,
  type ProviderId,
} from "@moonvane/core/protocol";
import { fullName, type Place } from "../../shared/place.js";
import { modelOf, modeOf } from "../app/shell.js";
import type { WorkElsewhere, Worktrees } from "../coordinator/worktrees.js";
import { LineCut } from "../sessions/host-process.js";
import { repositoryOf, whereIs } from "../sessions/repository.js";
import { promisedTo, type Sessions } from "../sessions/sessions.js";
import type { ServerSessions } from "./server-sessions.js";

/** What the server hands over. */
export type FromServer = WorkElsewhere & {
  /** What only the server had. */
  commits: number;
  files: number;
  /** Null while Claude hadn't been told anything: then `first` is what it is to be told. */
  carried: Carried | null;
  first: string | null;
  mode: PermissionMode | null;
  model: string | null;
  effort: EffortLevel | null;
  provider?: ProviderId;
  /** The agent was at work, and was stopped for it. */
  stopped: boolean;
};

const isText = (v: unknown): v is string => typeof v === "string";
const isCommit = (v: unknown): v is string => isText(v) && /^[0-9a-f]{40,64}$/.test(v);
const isCount = (v: unknown): v is number => Number.isInteger(v);

/** What a server sent, checked. Throws when it is nothing this MoonVane can take home. */
export function fromServerOf(value: unknown): FromServer {
  const { branch, head, open, bundle, commits, files, carried, first, mode, model, effort, provider, stopped } =
    isObject(value) ? value : {};
  const its = carried === null ? null : carriedOf(carried);
  const isWork = isText(branch) && isCommit(head) && (open === null || isCommit(open));
  const isRest = (bundle === null || isText(bundle)) && (first === null || isText(first)) && isCount(commits);
  if (!isWork || !isRest || !isCount(files) || (carried !== null && its === null))
    throw new Error("MoonVane can't read what the server sent. One of the two may be older.");
  const how = { mode: modeOf(mode), model: modelOf(model), stopped: stopped === true };
  const level = EFFORT_LEVELS.find((one) => one === effort) ?? null;
  return {
    branch,
    head,
    open,
    bundle,
    commits,
    files,
    carried: its,
    first,
    effort: level,
    ...(isProviderId(provider) && { provider }),
    ...how,
  };
}

/** What Claude is to know of it before you write. */
function movedWords(name: string, { carried, branch }: FromServer, cwd: string, on: string): string {
  const beside = carried && keptBeside(carried, cwd);
  return [
    `This session moved from the server ${name} to the computer of the person you work for, and goes on here.`,
    `Your working folder was ${carried?.from} and is ${cwd} now, a worktree on ${on === branch ? `the same branch, ${on}` : `the branch ${on}: ${branch} was taken here`}.`,
    "Your commits came along, and so did what you hadn't committed, though nothing is staged. What git ignores didn't, such as installed dependencies, and nothing you had started runs any more.",
    ...(beside ? [`What was saved beside the conversation is in ${beside} now.`] : []),
  ].join(" ");
}

const GOES_ON =
  "You were at work when this session moved, and were stopped for it. Go on from where you were. If you were waiting for an answer, ask again.";

export type BringsHome = {
  server: Pick<ServerSessions, "goingHome" | "packed" | "leaves" | "stays" | "commentsOf">;
  worktrees: Pick<Worktrees, "makeFrom">;
  sessions: Pick<Sessions, "comeHome" | "goesOnWith" | "list">;
  /** The folders you worked in, the last one first. */
  workedIn: () => Promise<readonly string[]>;
  /** Whether a folder holds a teammate's branch, where no session that can write starts. */
  isTeammates: (folder: string) => boolean;
};

/** Your own clone of `repository`. */
async function cloneOf(repository: Place, { workedIn, isTeammates }: BringsHome): Promise<string> {
  const roots = new Set((await workedIn()).map(repositoryOf));
  const isIts = (root: string) =>
    existsSync(root) && !isTeammates(root) && whereIs(root).repository.id === repository.id;
  const root = [...roots].find(isIts);
  if (root === undefined)
    throw new Error(
      `You haven't worked in ${fullName(repository)} on this computer. Start a session in your clone of it once, then bring this one home.`,
    );
  return root;
}

/** Gets session `id`, puts it in a worktree of `folder`'s clone, and ends it on the server. */
async function takes(id: string, folder: string, { server, worktrees, sessions }: BringsHome) {
  const its = fromServerOf(await server.packed(id));
  const { carried } = its;
  const twin = carried && sessions.goesOnWith(carried.id);
  if (twin) throw new Error(`It goes on here already, as ${twin}. Archive that one first.`);
  const made = await worktrees.makeFrom(
    folder,
    its,
    () => promisedTo(sessions.list()),
    async (cwd) => {
      const undo = carried && settle(carried, cwd);
      await server.leaves(id).catch((err: unknown) => {
        // It most likely ended there, and all of it is here. Taking that away could leave it nowhere.
        if (err instanceof LineCut) return;
        undo?.();
        throw err;
      });
    },
  );
  return { ...made, its };
}

/**
 * Has session `id` of the server go on here, and resolves with the session it is now, which starts. Rejects with why it
 * can't; then it is still on the server, and nothing of it here.
 */
export async function bringHome(id: string, deps: BringsHome): Promise<{ id: string; ready: Promise<void> }> {
  const { server, sessions } = deps;
  const { name, title, repository, link } = server.goingHome(id);
  const folder = await cloneOf(repository, deps);
  const { comments } = server.commentsOf(id);
  const { its, cwd, branch } = await takes(id, folder, deps).catch(async (err: unknown) => {
    // Without a line to it the server does this by itself.
    await server.stays().catch(() => undefined);
    throw err;
  });
  const { carried, commits, files, mode, model, effort, provider, first: firstMessage } = its;
  const goesOn = { text: GOES_ON, by: { who: "moonvane" as const, label: `moved from ${name}` } };
  const moved = carried && {
    text: movedWords(name, its, cwd, branch),
    by: { who: "moonvane" as const, label: "home", home: { at: Date.now(), from: name, commits, files } },
    ...(its.stopped && { next: goesOn }),
  };
  return sessions.comeHome(cwd, {
    ...{ title, mode, model, effort, resume: carried?.id ?? null, firstMessage, moved, link },
    ...(provider && { provider }),
    ...(comments && { comments }),
  });
}

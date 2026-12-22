// What happens to a review session once its pull request is over, or no longer asks you (RS4): it is archived, unless
// drafts that never went out are still kept, which only you may drop.

import type { PullEnd, Unpushed } from "@moonvane/azure-devops/protocol";
import type { SessionInfo } from "../../sessions.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { draftsKey, readDrafts, readSettles, writeChecks, writeDrafts, writeSettles } from "./drafts.js";

type Pull = Parameters<typeof draftsKey>[0];

const SAID: Record<PullEnd, string> = {
  completed: "was completed",
  abandoned: "was abandoned",
  left: "no longer asks you for a review",
};

/** "was completed", after the pull request's name. */
export const endWords = (end: PullEnd) => SAID[end];

/** What on `pull` was never sent, a line each: comments, replies and settled threads; null when they can't be read. */
export function unsentOf(pull: Pull): { where: string; said: string }[] | null {
  try {
    const key = draftsKey(pull);
    return [
      ...readDrafts(key).map((d) => ({ where: `${d.path}:${d.line}`, said: d.text })),
      ...readSettles(key).map((s) => ({
        where: `thread ${s.thread}`,
        said: s.status === "fixed" ? "Resolved" : "Won't fix",
      })),
    ];
  } catch {
    // Not a failure to show here: the review stays, and says that its drafts can't be read.
    return null;
  }
}

/** Drops everything kept on `pull`: its drafts, settled threads and ticked checks. Throws when they can't be. */
export function forget(pull: Pull): void {
  const key = draftsKey(pull);
  writeDrafts(key, []);
  writeSettles(key, []);
  writeChecks(key, []);
}

const nothingLeft = (left: Unpushed | null | undefined) => left != null && left.commits + left.files === 0;

/**
 * The pull requests' sessions to archive by themselves: their pull requests ended, nothing of yours was left unsent or
 * unpushed, and Claude isn't in the middle of an answer. Your own waits until you look at something else (`shown`),
 * since its chat may be about more.
 */
export const spent = (sessions: readonly { info: SessionInfo; ring: RingState }[], shown: string | null) =>
  sessions.flatMap(({ info, ring }) => {
    const pull = info.pull ?? info.own;
    if (!info.ended || !pull || ring !== "idle") return [];
    if (info.own && (info.id === shown || !nothingLeft(info.unpushed))) return [];
    return unsentOf(pull)?.length === 0 ? [info] : [];
  });

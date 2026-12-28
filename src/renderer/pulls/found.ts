// What Claude's first read says on a row and in an open one (plan PL4): how long a review takes, and what it found. It
// never moves a pull request (decision 0060), so a read that comes in changes words and nothing else.

import type { FirstRead, InboxPull, Remark } from "@moonvane/azure-devops/protocol";

/** `kind` marks what asks for a closer look; `title` says why there is no read. */
export type Found = { text: string; kind: Remark["kind"] | null; title?: string };

const remarks = (read: FirstRead, kind: Remark["kind"]) =>
  (read.walk?.steps ?? []).flatMap((s) => (s.remark?.kind === kind ? [s.remark] : []));

function foundIn(read: FirstRead): Found {
  // Claude fills in the count and the remarks apart from each other, so the one that says most is the one to heed.
  const bugs = Math.max(read.signals?.likelyBugs ?? 0, remarks(read, "bug").length);
  if (bugs > 0) return { text: `${bugs} likely ${bugs === 1 ? "bug" : "bugs"}`, kind: "bug" };
  const asks = remarks(read, "ask").length;
  if (asks > 0) return { text: `${asks} to ask`, kind: "ask" };
  const missed = read.missed?.length ?? 0;
  if (missed > 0) {
    const part = missed === 1 ? "a chapter" : `${missed} chapters`;
    return { text: "read in part", kind: null, title: `Claude found nothing, but couldn't read ${part}` };
  }
  // A read from before the walkthroughs says nothing about questions.
  if (!read.walk) return { text: read.signals ? "no likely bug" : "read", kind: null };
  return { text: "nothing", kind: null };
}

/** What a row says Claude found; null when nobody asked Claude to read it. */
export function foundOf(read: InboxPull["firstRead"]): Found | null {
  if (!read) return null;
  switch (read.state) {
    case "queued":
      return { text: "in line", kind: null };
    case "reading":
      return { text: "reading", kind: null };
    case "failed":
      return { text: "couldn't read", kind: null, title: `Claude couldn't read this push: ${read.error}` };
    case "read":
      return foundIn(read.read);
  }
}

/** How much Claude found, in a sentence; null before it has read it. */
export function riskOf(read: InboxPull["firstRead"]): string | null {
  // A read from before these were asked for doesn't say that there is no bug.
  if (read?.state !== "read" || (!read.read.signals && !read.read.walk)) return null;
  const { kind, text } = foundIn(read.read);
  const asks = remarks(read.read, "ask").length;
  const worth = `${asks} ${asks === 1 ? "thing" : "things"} worth asking`;
  const bugs = kind === "bug" ? text : read.read.missed ? "No likely bug in what Claude read" : "No likely bug";
  return asks > 0 ? `${bugs}, ${worth}` : bugs;
}

/** The first thing to look at closely, a likely bug before a question; null without one. */
export function closerLook(read: InboxPull["firstRead"]): Remark | null {
  if (read?.state !== "read") return null;
  return remarks(read.read, "bug")[0] ?? remarks(read.read, "ask")[0] ?? null;
}

/** About how many minutes a review takes; null before Claude has read it. */
export const minutesOf = (pull: InboxPull) =>
  pull.firstRead?.state === "read" ? (pull.firstRead.read.signals?.minutes ?? null) : null;

/** Minutes in words: "77 min", and from an hour and a half "2 h 5 min". */
export function inTime(minutes: number): string {
  if (minutes < 90) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest === 0 ? "" : ` ${rest} min`}`;
}

/**
 * How long everything here takes to read; null while Claude still has some of it to read, since the total would grow.
 * One whose read failed, or that Claude doesn't read, is left out: no minutes are on their way for it.
 */
export function toRead(pulls: InboxPull[]): string | null {
  if (pulls.some((p) => p.firstRead?.state === "queued" || p.firstRead?.state === "reading")) return null;
  const known = pulls.map(minutesOf).filter((m) => m !== null);
  if (known.length === 0) return null;
  return `about ${inTime(known.reduce((sum, m) => sum + m, 0))} to read`;
}

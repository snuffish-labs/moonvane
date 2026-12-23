// What an open row says about its pull request (plan PL3, boards PL-list and PL-own): in a sentence what it does, and
// what stands in the way or is new, in words.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { plainText } from "../history/plain-text.js";
import { type NextPull, shortName, unansweredOf, voters, type Why } from "./next.js";

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });
const firstSentence = (text: string) => [...sentences.segment(text)][0]?.segment.trim() ?? text;

const LIST_MARK = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/;
const HEADING = /^\s*#/;
const hasWords = (line: string) => /\p{L}/u.test(line);

/**
 * The first sentence a description says something in, without Markdown's marks: past headings, code and the comments
 * of a template, over a paragraph's line breaks. A heading's words only when there is nothing else.
 */
function firstWords(description: string): string | null {
  const lines = description
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/^\s*```[\s\S]*?(?:^\s*```|$(?![\s\S]))/gm, "")
    .split("\n");
  const start = lines.findIndex((l) => hasWords(l) && !HEADING.test(l));
  const line = lines[start];
  if (line === undefined) {
    const heading = lines.find(hasWords);
    return heading === undefined ? null : plainText(heading);
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.trim() === "" || HEADING.test(l) || LIST_MARK.test(l));
  const paragraph = [line.replace(LIST_MARK, ""), ...rest.slice(0, end === -1 ? undefined : end)];
  return firstSentence(plainText(paragraph.join("\n")).replace(/\s+/g, " "));
}

/** What the pull request does, and whose words they are: Claude's once it has read it, else its author's. */
export function saysOf(pull: InboxPull): { by: "claude" | "author" | null; text: string } {
  if (pull.firstRead?.state === "read") {
    const { walk, summary } = pull.firstRead.read;
    return { by: "claude", text: walk?.lead ?? firstSentence(summary) };
  }
  if ("error" in pull.about) return { by: null, text: `Couldn't read the description: ${pull.about.error}` };
  const words = firstWords(pull.about.description);
  if (words !== null) return { by: "author", text: words };
  if (pull.firstRead?.state !== "failed") return { by: null, text: "It has no description." };
  const author = pull.author.id === pull.me ? "You" : shortName(pull.author.name);
  return { by: null, text: `${author} wrote no description, and Claude couldn't read this push.` };
}

/** How long a review takes and whether tests came with it, or how far Claude's read is; null when nobody asked it. */
export function readLine(read: InboxPull["firstRead"]): string | null {
  if (!read) return null;
  if (read.state === "failed") return "No time to go by until Claude has read it.";
  if (read.state !== "read") return "You can start now. Claude's read joins when it's done.";
  const { signals } = read.read;
  return (
    signals && `About ${signals.minutes} min to review. ${signals.testsAdded ? "Tests added." : "No tests added."}`
  );
}

/** What each reason of your own means, and what gets it out of the way. */
function inTheWay(why: Why, pull: InboxPull): string {
  switch (why) {
    case "conflict":
      return `What changed in ${pull.target} clashes with yours, and Azure DevOps can't merge the two by itself.`;
    case "build": {
      const failed = "error" in pull.checks ? [] : pull.checks.list.filter((c) => c.state === "failed" && c.blocking);
      const builds = failed.filter((c) => c.about === "build").map((c) => c.name);
      return `${builds.join(" and ") || "A build"} failed on your last push. It can't be merged until a build passes.`;
    }
    case "comments":
      return "Work through them one at a time, and answer or fix each.";
    case "against":
      return "Their vote stands until they change it.";
    case "policy":
      return "Azure DevOps doesn't merge it until this passes.";
    default:
      return "Ask someone in Azure DevOps to review it.";
  }
}

/** Claude's read on its way, in place of what it found. */
const COMING: Record<"queued" | "reading", string> = {
  queued: "Claude reads this after the ones before it",
  reading: "Claude is reading this pull request",
};

/** What Claude says to read first; null before it has read it. */
function readFirst(pull: InboxPull): string | null {
  const first = pull.firstRead?.state === "read" ? pull.firstRead.read.order[0] : undefined;
  return first ? `Start with ${first.path}. ${first.why}` : null;
}

/** Azure DevOps keeps a mention as the person's id, which says nothing to a reader. */
const MENTION = /@<[^>]*>\s*/g;

/** The first sentence of your oldest comment without an answer; null without one, or when it has no words. */
export function notAnswered({ comments }: InboxPull): string | null {
  const text = "error" in comments ? undefined : comments.yours.unanswered;
  const words = text === undefined ? null : firstWords(text.replace(MENTION, ""));
  return words && `Not answered yet: “${words}”`;
}

/** Why Claude's read failed; null when it didn't. */
export function stoppedBy(pull: InboxPull): { label: string; text: string } | null {
  if (pull.firstRead?.state !== "failed") return null;
  // Without a description, the row's own sentence already says that the read failed.
  const saidSo = !("error" in pull.about) && firstWords(pull.about.description) === null;
  const label = saidSo ? "Why it stopped:" : "Claude couldn't read this push:";
  return { label, text: pull.firstRead.error };
}

export type News = { heading: string; what: string; more: string | null };

/** What is new in one that is yours to review, or why it is; `what`: its reason, as the row says it. */
function reviewNews(pull: InboxPull, what: string, why: Why | undefined): News {
  const read = pull.firstRead?.state;
  const coming = read === "queued" || read === "reading" ? COMING[read] : null;
  if (why === "pushed")
    return {
      heading: pull.askedAs === pull.me ? "New since your review" : "New since your team's review",
      what: `${shortName(pull.author.name)} has pushed`,
      more: notAnswered(pull) ?? (coming ? `${coming}.` : readFirst(pull)),
    };
  if (why === "stacked")
    return {
      heading: "Builds on another",
      what,
      more: `Its branch starts from ${pull.target}, which has a pull request of its own.`,
    };
  // The row already says why it is yours, so its middle has room for this.
  if (coming)
    return {
      heading: "Claude's first read",
      what: coming,
      more: "What it finds, how long a review takes and where to start show here.",
    };
  if (read === "failed")
    return { heading: "What we know", what, more: `${pull.source} into ${pull.target}, ${pull.repository}` };
  return { heading: "Why it is yours to review", what, more: readFirst(pull) };
}

/** What is new or in the way, as the middle of an open row says it. */
export function newsOf({ pull, group, reason }: NextPull): News {
  // Only a draft and an update that passed can have no reason: then nothing stops it.
  const what =
    reason?.text ?? (voters(pull).length === 0 ? "Nobody is asked to review it yet" : "Nothing is in its way");
  switch (group) {
    case "stuck":
      return { heading: "What's in the way", what, more: inTheWay(reason?.why ?? "rest", pull) };
    case "ready":
      return { heading: "Ready to merge", what, more: `It merges cleanly with ${pull.target}.` };
    case "drafts":
      return { heading: "Still a draft", what, more: "Publish it in Azure DevOps when it is ready for review." };
    case "others":
      return {
        heading: "What it waits for",
        what,
        more: reason?.why === "asked" || pull.group === "updated" ? notAnswered(pull) : null,
      };
    case "deps":
      if (reason?.why === "pushed") return reviewNews(pull, what, "pushed");
      return { heading: "Dependency update", what: reason ? what : "Its build passed", more: readFirst(pull) };
    case "review":
      // A team's is ordered by who it asks, but what was pushed is the news.
      return reviewNews(pull, what, pull.group === "updated" ? "pushed" : reason?.why);
  }
}

/** Those whose vote counts, with yours as You. */
export const reviewersOf = (pull: InboxPull) =>
  voters(pull).map((r) => ({ ...r, called: r.id === pull.me ? "You" : r.name }));

/** What is left of your comments, or why that isn't known; null when there is nothing to say. */
export function yourComments(pull: InboxPull): { failed: boolean; text: string } | null {
  if ("error" in pull.comments) return { failed: true, text: `Couldn't read the comments: ${pull.comments.error}` };
  const left = unansweredOf(pull);
  if (left === 0) return null;
  return { failed: false, text: `${left} of your comments ${left === 1 ? "isn't" : "aren't"} answered` };
}

type PolicyLine = { id: string; state: "passed" | "failed" | "running"; text: string };

/** The policies as lines: those that don't pass, or that all do. */
export function policyLines(checks: InboxPull["checks"]): PolicyLine[] {
  if ("error" in checks) return [{ id: "error", state: "failed", text: `Couldn't read the checks: ${checks.error}` }];
  if (checks.list.length === 0) return [];
  const left = checks.list.filter((c) => c.state !== "passed");
  if (left.length === 0) return [{ id: "all", state: "passed", text: "Every policy passed" }];
  const words = { failed: "failed", running: "not done", passed: "passed" };
  return left.map((c) => ({
    id: c.id,
    state: c.state,
    text: `${c.name}, ${words[c.state]}${c.blocking ? "" : ", optional"}`,
  }));
}

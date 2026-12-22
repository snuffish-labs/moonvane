// The words over the list and on its folded lines (plan PL2): what to do next, in a sentence, from the list's own order.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { ageOf } from "../window/sessions.js";
import { inTime, minutesOf } from "./found.js";
import { answersOf, count, type NextPull, shortName, together, type Why } from "./next.js";

const NUMBERS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const number = (n: number) => NUMBERS[n] ?? String(n);

/** The longest topic that still reads as a noun in a sentence. */
const TOPIC_MAX = 40;
/** A title that starts as a conventional commit names a kind of change, not what it is about. */
const COMMIT = /^(feat|fix|chore|docs|refactor|test|build|ci|perf|style|revert)\b/i;

/** What a title is about, as many start with it: "order history" from "Order history: load more". Null without one. */
export function topicOf(title: string): string | null {
  const topic = title.slice(0, Math.max(0, title.indexOf(":"))).trim();
  if (topic === "" || topic.length > TOPIC_MAX || COMMIT.test(topic)) return null;
  // "API" and "PAY-12" keep their capitals.
  return /^\p{Lu}(\p{Ll}|\s|$)/u.test(topic) ? topic.charAt(0).toLowerCase() + topic.slice(1) : topic;
}

/** A list in words: "a, b and c". */
const listed = (words: string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

const nextUp = (p: InboxPull) => `Review ${shortName(p.author.name)}'s ${topicOf(p.title) ?? `!${p.id}`} next.`;

/** The first review's reason, as a sentence. */
function whyFirst({ pull, reason }: NextPull): string {
  const answers = answersOf(pull);
  if (reason?.why === "pushed" && answers)
    return `${shortName(pull.author.name)} has pushed, and ${
      answers.all === 1
        ? "your comment is"
        : `${number(answers.answered).toLowerCase()} of your ${number(answers.all).toLowerCase()} comments are`
    } answered.`;
  if (reason?.why === "pushed") return `${shortName(pull.author.name)} has pushed since your review.`;
  if (reason?.why === "last-vote") return "Your vote is the only one missing.";
  if (reason?.why === "team") return "It asks your team.";
  return reason?.text.startsWith("Waited") ? `It has w${reason.text.slice(1)}.` : "It was just opened.";
}

/** What Claude has of the first one: how long it takes, or how far the reading is; null when nobody asked it. */
function readFirst(review: NextPull[]): string | null {
  const [first] = review;
  if (!first) return null;
  const minutes = minutesOf(first.pull);
  if (minutes !== null) return `About ${inTime(minutes)} to read.`;
  if (first.pull.firstRead?.state !== "reading") return null;
  const queued = review.filter((e) => e.pull.firstRead?.state === "queued").length;
  return `Claude is reading it now${queued === 0 ? "" : `, and has ${queued} more in line`}.`;
}

/** What stops your own, in the order the rules look for it. */
const STOPS: Partial<Record<Why, string>> = {
  conflict: "a conflict",
  build: "a failed build",
  comments: "comments to answer",
  against: "a vote against",
  policy: "a failed policy",
  reviewers: "too few reviewers",
};

function whatStops(stuck: NextPull[]): string {
  const stops = [...new Set(stuck.map((e) => STOPS[e.reason?.why ?? "rest"]).filter((s) => s !== undefined))];
  return `${stuck.length === 1 ? "Yours has" : "Yours have"} ${listed(stops)}.`;
}

/** `done`: nothing at all needs you, which the calm picture then says too. */
export type Lead = { lead: string; sub: string; done?: true };

const waits = (n: number) => (n === 1 ? "waits" : "wait");
const sentences = (...all: (string | null)[]) => all.filter((s) => s !== null).join(" ");
const needYou = (stuck: NextPull[], of: string) =>
  `${number(stuck.length)} of your ${of} ${stuck.length === 1 ? "needs" : "need"} you.`;

/** What needs you among those the list leaves out; null when nothing does. */
function elsewhere(left: NextPull[]): string | null {
  const review = left.filter((e) => e.group === "review").length;
  const stuck = left.filter((e) => e.group === "stuck");
  if (review + stuck.length === 0) return null;
  return sentences(
    review > 0 ? `${number(review)} ${waits(review)} for your review.` : null,
    stuck.length > 0 ? needYou(stuck, "own") : null,
  );
}

/** Nothing to review and nothing stuck: what is ready, or that you're done. */
function restLead(entries: NextPull[], merge: string | null, left: NextPull[], whole: boolean): Lead {
  const others = elsewhere(left);
  const updates = entries.filter((e) => e.group === "deps").length;
  const toRead =
    updates > 0 ? `${count(updates, "dependency update")} ${updates === 1 ? "is" : "are"} left to review.` : null;
  if (merge) return { lead: merge, sub: sentences(others, toRead) || "Nothing waits for your review." };
  const waiting = entries.filter((e) => e.group === "others").length;
  return {
    lead: others || !whole ? "Nothing here needs you." : "You're done. Nothing here needs you.",
    sub:
      sentences(others, waiting > 0 ? `${waiting} ${waits(waiting)} for others.` : null, toRead) ||
      "Only your drafts are left.",
    ...(others || !whole ? {} : { done: true }),
  };
}

/**
 * The sentence over the list, and the line under it that says why. `left`: those the tab or the view leaves out.
 * `whole`: the latest sync read everything, so what isn't here isn't there.
 */
export function leadOf(entries: NextPull[], left: NextPull[], whole: boolean): Lead {
  const of = (group: NextPull["group"]) => entries.filter((e) => e.group === group);
  const [first] = of("review");
  const stuck = of("stuck");
  const stops = stuck.length > 0 ? whatStops(stuck) : null;
  const ready = of("ready").length;
  const merge = ready > 0 ? `${number(ready)} of yours ${ready === 1 ? "is" : "are"} ready to merge.` : null;
  if (first)
    return {
      lead: sentences(nextUp(first.pull), stops && needYou(stuck, "own")),
      sub: sentences(whyFirst(first), readFirst(of("review")), stops ?? merge),
    };
  if (!stops) return restLead(entries, merge, left, whole);
  const own = entries.filter((e) => e.pull.group === "yours").length;
  return {
    lead: own === 1 ? "Yours needs you." : needYou(stuck, number(own).toLowerCase()),
    sub: sentences(stops, merge),
  };
}

const oldest = (entries: NextPull[]) =>
  entries.map((e) => e.pull).reduce((a, b) => (Date.parse(b.created) < Date.parse(a.created) ? b : a));

/** Which updates go in one go, and what is wrong with the others. */
function updatesNote(entries: NextPull[]): string {
  const passed = together(entries).length;
  const failed = entries.filter((e) => e.reason?.why === "build").length;
  const all = passed === entries.length ? "All" : String(passed);
  return (
    [
      passed > 0 ? `${all} passed and can be reviewed in one go` : null,
      failed > 0 ? `${failed} failed ${failed === 1 ? "its build" : "their builds"}` : null,
    ]
      .filter((s) => s !== null)
      .join(", ") || "Each stands by itself"
  );
}

/** A folded group's line: how many it holds, and what matters most in it. */
export function foldOf(
  group: "others" | "deps" | "drafts",
  entries: NextPull[],
  now: number,
): { title: string; note: string } {
  const n = entries.length;
  const opened = (p: InboxPull) => {
    const age = ageOf(Math.max(0, now - Date.parse(p.created)));
    return age === "now" ? "was just opened" : `was opened ${age} ago`;
  };
  if (group === "drafts")
    return {
      title: `${n} ${n === 1 ? "draft" : "drafts"} of yours`,
      note: `The oldest ${opened(oldest(entries))}`,
    };
  if (group === "deps") return { title: count(n, "dependency update"), note: updatesNote(entries) };
  const own = entries.filter((e) => e.pull.group === "yours");
  const title = `${n} waiting for others`;
  if (own.length === 0) return { title, note: "None of them is yours" };
  const p = oldest(own);
  return { title, note: `Your oldest, !${p.id}, ${opened(p)}` };
}

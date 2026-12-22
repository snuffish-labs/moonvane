// What to do with each open pull request, in which order, and why (plan PL1). Fixed rules on what Azure DevOps says:
// Claude's reads never move one, so nothing jumps when a read is done.

import type { InboxPull, Reviewer } from "@moonvane/azure-devops/protocol";

/** The groups in the order they show, with their headings. */
export const NEXT_GROUPS = [
  { group: "review", title: "Review now" },
  { group: "stuck", title: "Yours, needs you" },
  { group: "ready", title: "Yours, ready to merge" },
  { group: "others", title: "Waiting for others" },
  { group: "drafts", title: "Your drafts" },
] as const;
export type NextGroup = (typeof NEXT_GROUPS)[number]["group"];

/** What a reason is about, for the sentence over the list. */
export type Why =
  /* Yours to review. */
  | "pushed"
  | "last-vote"
  | "waited"
  | "team"
  /* Yours to fix. */
  | "conflict"
  | "build"
  | "comments"
  | "against"
  | "policy"
  | "reviewers"
  /* Nothing for you to do but merge or wait. */
  | "rest";

/** Why a pull request stands where it does. */
export type Reason = { why: Why; text: string; tone: "error" | "success" | null };

/** Where a pull request stands: its group, its place there (lower first), and why; null for a draft with no news. */
type Place = { group: NextGroup; rank: number; reason: Reason | null };

export type NextPull = { pull: InboxPull; group: NextGroup; reason: Reason | null };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const plain = (text: string, why: Why = "rest"): Reason => ({ why, text, tone: null });
const bad = (text: string, why: Why = "rest"): Reason => ({ why, text, tone: "error" });
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** A person's first name, also from "Lind, Anna", and a team's own name from Azure DevOps' "[Shop]\Web". */
export function shortName(name: string): string {
  if (name.startsWith("[")) return name.slice(name.lastIndexOf("\\") + 1);
  const first = name.includes(",") ? name.slice(name.indexOf(",") + 1).trim() : name;
  return first.split(" ")[0] || name;
}

/** Since it was opened: Azure DevOps doesn't say when you were asked. */
function waited(created: string, now: number): string {
  const ms = now - Date.parse(created);
  if (ms < HOUR) return "Just opened";
  return `Waited ${ms < DAY ? count(Math.floor(ms / HOUR), "hour") : count(Math.floor(ms / DAY), "day")}`;
}

/** The policies that must pass before it can be merged; none are known when they couldn't be read. */
const mustPass = (p: InboxPull) => ("error" in p.checks ? [] : p.checks.list.filter((c) => c.blocking));
const buildFailed = (p: InboxPull) => mustPass(p).some((c) => c.about === "build" && c.state === "failed");

/** Those whose vote counts: not who wrote it, whom Azure DevOps also lets vote, nor who declined to review. */
export const voters = (p: InboxPull) => p.reviewers.filter((r) => r.id !== p.author.id && !r.declined);

/** A teammate's pull request whose review is yours to do. */
function toReview(p: InboxPull, now: number): Place {
  const place = (rank: number, why: Why, text: string): Place => ({ group: "review", rank, reason: plain(text, why) });
  const pushed = p.group === "updated";
  // Started, not finished: how far you are, as PullReview counts it.
  const read = p.viewed ? `, ${p.viewed.seen} of ${p.viewed.files} read` : "";
  if (p.askedAs !== p.me)
    return place(
      3,
      "team",
      pushed ? (read ? `New push${read}` : "New push since your team's review") : `Asks your team${read}`,
    );
  if (pushed) return place(0, "pushed", read ? `New push${read}` : "New push since your review");
  const others = voters(p).filter((r) => r.id !== p.askedAs);
  if (others.length > 0 && others.every((r) => r.vote > 0))
    return place(1, "last-vote", read ? `Your vote is left${read}` : "Only your vote is missing");
  return place(2, "waited", `${waited(p.created, now)}${read}`);
}

/** What a teammate's pull request waits for after your vote. */
function afterYourVote(p: InboxPull): string {
  const all = voters(p);
  const asked = all.find((r) => r.id === p.askedAs);
  const author = shortName(p.author.name);
  if (!asked || asked.vote < 0) return `Waits for ${author} after your review`;
  const approved = p.askedAs === p.me ? "You approved" : "Your team approved";
  if (all.some((r) => r.vote < 0)) return `${approved}, waits for ${author}`;
  const left = all.filter((r) => r.vote === 0);
  const [one] = left;
  if (!one) return approved;
  return `${approved}, ${left.length === 1 ? `${shortName(one.name)} is left` : `${left.length} votes are left`}`;
}

function theirs(p: InboxPull, now: number): Place {
  const others = (reason: Reason): Place => ({ group: "others", rank: 1, reason });
  const author = shortName(p.author.name);
  if (p.group === "reviewed") return others(plain(afterYourVote(p)));
  if (p.draft) return others(plain(`Still a draft, ${author} works on it`));
  if (buildFailed(p)) return others(bad(`Build failed, ${author} fixes it`));
  return toReview(p, now);
}

/** What stops your own pull request until you do something, the hardest stop first. */
function stopped(p: InboxPull): { rank: number; reason: Reason } | null {
  if (p.conflicts) return { rank: 0, reason: bad(`Conflicts with ${p.target}`, "conflict") };
  if (buildFailed(p)) return { rank: 1, reason: bad("Build failed", "build") };
  if (p.toWorkThrough) return { rank: 2, reason: plain(`${count(p.toWorkThrough, "comment")} to answer`, "comments") };
  const no = voters(p).find((r) => r.vote < 0);
  if (no)
    return {
      rank: 3,
      reason: plain(`${shortName(no.name)} ${no.vote === -10 ? "rejected it" : "waits for you"}`, "against"),
    };
  const rule = mustPass(p).find((c) => c.about === "other" && c.state === "failed");
  if (rule) return { rank: 4, reason: bad(`${rule.name} fails`, "policy") };
  if (voters(p).length === 0) return { rank: 5, reason: plain("No reviewers yet", "reviewers") };
  return null;
}

/** Who hasn't voted, by name while there are at most two. */
function missingVotes(left: Reviewer[]): string {
  const [a, b] = left.map((r) => shortName(r.name));
  if (left.length > 2) return `${left.length} haven't voted`;
  return b ? `${a} and ${b} haven't voted` : `${a} hasn't voted`;
}

/** Your own pull request with nothing for you to fix: ready, or what it still waits for. */
function onItsWay(p: InboxPull): Place {
  const others = (text: string): Place => ({ group: "others", rank: 0, reason: plain(text) });
  const left = voters(p).filter((r) => r.vote === 0);
  const required = left.filter((r) => r.required);
  const onVotes = mustPass(p).filter((c) => c.about === "votes");
  // Without a policy on votes nothing says how many are enough, so everyone asked has to have voted.
  const enough = onVotes.length > 0 ? onVotes.every((c) => c.state === "passed") : left.length === 0;
  const approved = voters(p).some((r) => r.vote > 0);
  if (required.length > 0) return others(missingVotes(required));
  if (!enough || !approved) {
    if (left.length > 0) return others(missingVotes(left));
    return { group: "stuck", rank: 5, reason: plain("Needs one more reviewer", "reviewers") };
  }
  // What isn't known never looks like a pass.
  if ("error" in p.checks) return others("Approved, but the checks couldn't be read");
  const waits = mustPass(p).find((c) => c.state !== "passed");
  if (waits)
    return others(waits.about === "build" ? "Approved, the build is running" : `Approved, waits for ${waits.name}`);
  if (p.toWorkThrough === null) return others("Approved, comments not read yet");
  if (p.conflicts === null) return others("Approved, not checked for conflicts yet");
  return {
    group: "ready",
    rank: 0,
    reason: { why: "rest", text: p.checks.build === "passed" ? "Approved, build passed" : "Approved", tone: "success" },
  };
}

function yours(p: InboxPull): Place {
  const stop = stopped(p);
  // A draft isn't shown to anyone yet, so nobody asked is no news there.
  if (p.draft) return { group: "drafts", rank: 0, reason: stop && stop.rank < 5 ? stop.reason : null };
  return stop ? { group: "stuck", ...stop } : onItsWay(p);
}

/**
 * Every pull request with its group and reason, in the order to take them: by group, then by what is most pressing in
 * it, then the oldest, then the lowest number.
 */
export function byNext(pulls: InboxPull[], now: number): NextPull[] {
  return pulls
    .map((pull) => ({ pull, ...(pull.group === "yours" ? yours(pull) : theirs(pull, now)) }))
    .sort(
      (a, b) =>
        groupIndex(a.group) - groupIndex(b.group) ||
        a.rank - b.rank ||
        Date.parse(a.pull.created) - Date.parse(b.pull.created) ||
        a.pull.id - b.pull.id,
    )
    .map(({ pull, group, reason }) => ({ pull, group, reason }));
}

const groupIndex = (group: NextGroup) => NEXT_GROUPS.findIndex((g) => g.group === group);

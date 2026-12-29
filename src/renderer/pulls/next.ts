// What to do with each open pull request, in which order, and why (plan PL1). Fixed rules on what Azure DevOps says:
// Claude's reads never move one, so nothing jumps when a read is done.

import { byBot, type InboxPull, type LatePush, type Reviewer } from "@moonvane/azure-devops/protocol";
import { numberOf, onGitHub } from "./host.js";
import { baseOf, type Stacked, stacked } from "./stack.js";

/** The groups in the order they show, with their headings. */
export const NEXT_GROUPS = [
  { group: "review", title: "Review now" },
  { group: "stuck", title: "Yours, needs you" },
  { group: "ready", title: "Yours, ready to merge" },
  { group: "others", title: "Waiting for others" },
  { group: "deps", title: "Dependency updates" },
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
  | "stacked"
  /* Yours to fix. */
  | "conflict"
  | "build"
  | "comments"
  | "against"
  | "policy"
  | "reviewers"
  | "queue"
  | "late"
  /* Its author's to answer. */
  | "asked"
  /* Nothing for you to do but merge or wait. */
  | "building"
  | "no-write"
  | "rest";

/** Why a pull request stands where it does. */
export type Reason = { why: Why; text: string; tone: "error" | "success" | null };

/** Where a pull request stands: its group, its place there (lower first), and why; null for a draft with no news, or an update that passed. */
type Place = { group: NextGroup; rank: number; reason: Reason | null };

/** `on`: the pull request right above it that it builds on. */
export type NextPull = { pull: InboxPull; group: NextGroup; reason: Reason | null; on: InboxPull | null };

/** A number can stand for one pull request in each repository, so a key names the repository too. */
export const keyOf = (p: Pick<InboxPull, "organization" | "repositoryId" | "id">) =>
  `${p.organization}/${p.repositoryId}/${p.id}`;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const plain = (text: string, why: Why = "rest"): Reason => ({ why, text, tone: null });
const bad = (text: string, why: Why = "rest"): Reason => ({ why, text, tone: "error" });
export const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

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
/** GitHub's own word for all its checks together: which of them must pass isn't read. */
const buildFailed = (p: InboxPull) =>
  onGitHub(p)
    ? !("error" in p.checks) && p.checks.build === "failed"
    : mustPass(p).some((c) => c.about === "build" && c.state === "failed");
/** What a reviewer gives, in the host's word. */
export const voteWord = (p: InboxPull) => (onGitHub(p) ? "review" : "vote");
/** Its past tense, as in "hasn't voted". */
export const votedWord = (p: InboxPull) => (onGitHub(p) ? "reviewed" : "voted");

/** Those whose vote counts: not who wrote it, whom Azure DevOps also lets vote, nor who declined to review. */
export const voters = (p: InboxPull) => p.reviewers.filter((r) => r.id !== p.author.id && !r.declined);

/** How many of your comments are answered, once one is. Azure DevOps doesn't say by which push, or whether you settled it yourself. */
export function answersOf({ comments }: InboxPull): { answered: number; all: number } | null {
  return "error" in comments || comments.yours.answered === 0 ? null : comments.yours;
}

/** How many of your comments have no answer yet; none when they couldn't be read. */
export const unansweredOf = ({ comments }: InboxPull) =>
  "error" in comments ? 0 : comments.yours.all - comments.yours.answered;

/** The push in fewer words, where a row has more to say after them. */
function shortPush(p: InboxPull): string {
  const answers = answersOf(p);
  return answers ? `${answers.answered} of ${answers.all} answered` : "New push";
}

/** The reason of a review in fewer words. */
function shortly({ why, text }: Reason, p: InboxPull): string {
  if (why === "pushed") return shortPush(p);
  return why === "last-vote" ? `Your ${voteWord(p)} is left` : text;
}

/** A push since the last review, `whose` it was: in fewer words where how far you have `read` follows. */
function newPush(p: InboxPull, whose: string, read: string): string {
  if (read) return `${shortPush(p)}${read}`;
  const answers = answersOf(p);
  if (answers?.all === 1) return "Your comment is answered";
  if (answers) return `${answers.answered} of your ${answers.all} comments answered`;
  return `New push since ${whose} review`;
}

/** A teammate's pull request whose review is yours to do. */
function toReview(p: InboxPull, now: number): Place {
  const place = (rank: number, why: Why, text: string): Place => ({ group: "review", rank, reason: plain(text, why) });
  const pushed = p.group === "updated";
  // Started, not finished: how far you are, as PullReview counts it.
  const read = p.viewed ? `, ${p.viewed.seen} of ${p.viewed.files} read` : "";
  if (p.askedAs !== p.me) {
    if (pushed) return place(3, "team", newPush(p, "your team's", read));
    return place(3, "team", `Asks your team${read}`);
  }
  if (pushed) return place(0, "pushed", newPush(p, "your", read));
  const others = voters(p).filter((r) => r.id !== p.askedAs);
  if (others.length > 0 && others.every((r) => r.vote > 0))
    return place(1, "last-vote", read ? `Your ${voteWord(p)} is left${read}` : `Only your ${voteWord(p)} is missing`);
  return place(2, "waited", `${waited(p.created, now)}${read}`);
}

/** What keeps a bot's update from going with the others in one go; null when it passed. What isn't known is no pass. */
function updateStop(p: InboxPull): { rank: number; reason: Reason } | null {
  if (p.conflicts) return { rank: 3, reason: bad(`Conflicts with ${p.target}`, "conflict") };
  if (buildFailed(p)) return { rank: 3, reason: bad("Build failed", "build") };
  if ("error" in p.checks) return { rank: 2, reason: plain("Its checks couldn't be read") };
  const left = mustPass(p).find((c) => c.about !== "votes" && c.state !== "passed");
  if (left?.state === "failed") return { rank: 2, reason: bad(`${left.name} fails`, "policy") };
  if (left) return { rank: 2, reason: plain(`${left.name} isn't done`) };
  if (p.checks.build !== "passed") return { rank: 2, reason: plain("No build says it works") };
  if (p.conflicts === null) return { rank: 2, reason: plain("Not checked for conflicts yet") };
  return null;
}

/** A bot's update that waits for your vote. One that passed has a reason only when you have been there before. */
function update(p: InboxPull): Place {
  const stop = updateStop(p);
  if (stop) return { group: "deps", ...stop };
  const read = p.viewed ? `${p.viewed.seen} of ${p.viewed.files} read` : null;
  if (p.group === "updated")
    return {
      group: "deps",
      rank: 0,
      reason: plain(read ? `New push, ${read}` : "New push since your review", "pushed"),
    };
  return { group: "deps", rank: 0, reason: read ? plain(read) : null };
}

/** What a teammate's pull request waits for after your vote. */
function afterYourVote(p: InboxPull): Reason {
  const all = voters(p);
  const asked = all.find((r) => r.id === p.askedAs);
  const author = shortName(p.author.name);
  if (!asked || asked.vote < 0) {
    const n = unansweredOf(p);
    return n > 0
      ? plain(`${author} has ${count(n, "comment")} from you`, "asked")
      : plain(`Waits for ${author} after your review`);
  }
  const approved = p.askedAs === p.me ? "You approved" : "Your team approved";
  if (all.some((r) => r.vote < 0)) return plain(`${approved}, waits for ${author}`);
  const left = all.filter((r) => r.vote === 0);
  const [one] = left;
  if (!one) return plain(approved);
  return plain(
    `${approved}, ${left.length === 1 ? `${shortName(one.name)} is left` : `${left.length} ${voteWord(p)}s are left`}`,
  );
}

function theirs(p: InboxPull, now: number): Place {
  const others = (reason: Reason): Place => ({ group: "others", rank: 1, reason });
  const author = shortName(p.author.name);
  if (p.group === "reviewed") return others(afterYourVote(p));
  if (p.draft) return others(plain(`Still a draft, ${author} works on it`));
  if (byBot(p)) return update(p);
  if (buildFailed(p)) return others(bad(`Build failed, ${author} fixes it`));
  return toReview(p, now);
}

type Stop = { rank: number; reason: Reason };

/** Whether it needs a vote at all: GitHub says so by a rule, and without one you may merge it alone. */
const asksVotes = (p: InboxPull) =>
  !onGitHub(p) || "error" in p.checks || mustPass(p).some((c) => c.about === "votes" && c.state !== "passed");

/** What stops your own pull request until you do something, the hardest stop first. */
function stopped(p: InboxPull): Stop | null {
  if (p.conflicts) return { rank: 0, reason: bad(`Conflicts with ${p.target}`, "conflict") };
  if (buildFailed(p)) return { rank: 1, reason: bad("Build failed", "build") };
  return stoppedInReview(p);
}

function stoppedInReview(p: InboxPull): Stop | null {
  if (p.toWorkThrough) return { rank: 2, reason: plain(`${count(p.toWorkThrough, "comment")} to answer`, "comments") };
  const no = voters(p).find((r) => r.vote < 0);
  if (no)
    return {
      rank: 3,
      reason: plain(`${shortName(no.name)} ${no.vote === -10 ? "rejected it" : "waits for you"}`, "against"),
    };
  const rule = mustPass(p).find((c) => c.about === "other" && c.state === "failed");
  if (rule) return { rank: 4, reason: bad(`${rule.name} fails`, "policy") };
  if (voters(p).length === 0 && asksVotes(p)) return { rank: 5, reason: plain("No reviewers yet", "reviewers") };
  return null;
}

/** Who hasn't voted, by name while there are at most two. */
function missingVotes(p: InboxPull, left: Reviewer[]): string {
  const voted = votedWord(p);
  const [a, b] = left.map((r) => shortName(r.name));
  if (left.length > 2) return `${left.length} haven't ${voted}`;
  return b ? `${a} and ${b} haven't ${voted}` : `${a} hasn't ${voted}`;
}

/** Whether someone's vote is for it. */
export const isApproved = (p: InboxPull) => voters(p).some((r) => r.vote > 0);

/** Your own pull request with nothing for you to fix: ready, or what it still waits for. */
function onItsWay(p: InboxPull): Place {
  const others = (text: string): Place => ({ group: "others", rank: 0, reason: plain(text) });
  const left = voters(p).filter((r) => r.vote === 0);
  const required = left.filter((r) => r.required);
  const onVotes = mustPass(p).filter((c) => c.about === "votes");
  // Without a policy on votes nothing says how many are enough, so everyone asked has to have voted.
  const enough = onVotes.length > 0 ? onVotes.every((c) => c.state === "passed") : left.length === 0;
  if (required.length > 0) return others(missingVotes(p, required));
  const alone = voters(p).length === 0 && !asksVotes(p);
  if (!enough || !(isApproved(p) || alone)) {
    if (left.length > 0) return others(missingVotes(p, left));
    return { group: "stuck", rank: 5, reason: plain("Needs one more reviewer", "reviewers") };
  }
  return onceReviewed(p, alone ? "Needs no review" : "Approved");
}

/** Your own pull request that no reviewer holds up, as `said`: ready, or the check it waits for. */
function onceReviewed(p: InboxPull, said: string): Place {
  const others = (text: string, why?: Why): Place => ({ group: "others", rank: 0, reason: plain(text, why) });
  // What isn't known never looks like a pass.
  if ("error" in p.checks) return others(`${said}, but the checks couldn't be read`);
  const waits = mustPass(p).find((c) => c.state !== "passed");
  if (waits?.about === "build" || (onGitHub(p) && p.checks.build === "running"))
    return others(`${said}, the build is running`, "building");
  if (waits) return others(`${said}, waits for ${waits.name}`);
  if (p.toWorkThrough === null) return others(`${said}, comments not read yet`);
  if (p.conflicts === null) return others(`${said}, not checked for conflicts yet`);
  const text = p.checks.build === "passed" ? `${said}, build passed` : said;
  return { group: "ready", rank: 0, reason: { why: "rest", text, tone: "success" } };
}

const NTH = new Intl.PluralRules("en", { type: "ordinal" });
const ENDINGS: Record<string, string> = { one: "st", two: "nd", few: "rd" };
const nth = (n: number) => `${n}${ENDINGS[NTH.select(n)] ?? "th"}`;

function yours(p: InboxPull, base: InboxPull | undefined): Place {
  const queue = p.merging?.queue;
  if (queue?.state === "in") {
    const place = queue.place === null ? "" : `, ${nth(queue.place)} in line`;
    return { group: "others", rank: 0, reason: plain(`In the merge queue${place}`, "queue") };
  }
  const stop = stopped(p);
  // A draft isn't shown to anyone yet, so nobody asked is no news there.
  if (p.draft) return { group: "drafts", rank: 0, reason: stop && stop.rank < 5 ? stop.reason : null };
  if (stop) return { group: "stuck", ...stop };
  const place = onItsWay(p);
  // It could go back as it is, but whatever threw it out may do so again.
  if (queue?.state === "thrown" && place.group === "ready")
    return {
      group: "stuck",
      rank: 1,
      reason: bad(`Thrown out of the queue${queue.why === null ? "" : `, ${queue.why}`}`, "queue"),
    };
  // Merged now, it would go into the other one's branch.
  if (base && place.group !== "stuck")
    return { group: "others", rank: 0, reason: plain(`Builds on ${numberOf(base)}`) };
  return place.group === "ready" ? sinceApproved(p, place) : place;
}

/** What someone else pushed after the approval; null when nobody did, or that isn't known. */
export const pushedLate = ({ late }: Pick<InboxPull, "late">): LatePush | null =>
  late && !("error" in late) ? late : null;

/** Whose it is, by first name; from the third on they are counted. */
const whoseOf = ({ by }: LatePush) => (by.length > 2 ? `${by.length} people` : by.map(shortName).join(" and "));

/** What was pushed, in a row's words. */
const lateRow = (late: LatePush) =>
  `${late.pushed ? `${whoseOf(late)} pushed` : `New ${late.commits === 1 ? "commit" : "commits"} by ${whoseOf(late)}`} after the approval`;

/** The same in a sentence, with how much it was, and `approvers` where nothing beside it names them. */
export function lateWords(late: LatePush, approvers = "they"): string {
  const who = whoseOf(late);
  if (!late.pushed) return `${count(late.commits, "new commit")} by ${who} after ${approvers} approved`;
  return `${who} pushed ${late.commits > 0 ? `${count(late.commits, "commit")} ` : ""}after ${approvers} approved`;
}

/** One that is done, where you can't merge: nothing is left for you to do (issue 2203). */
const forWhoCan = (p: InboxPull): Place => ({
  group: "others",
  rank: 0,
  reason: plain(`${isApproved(p) ? "Approved" : "Needs no review"}, waits for someone who can merge`, "no-write"),
});

/** One ready to merge, unless someone else pushed after the approval: that is yours to look at first (issue 1859). */
function sinceApproved(p: InboxPull, ready: Place): Place {
  const late = pushedLate(p);
  if (late) return { group: "stuck", rank: 5, reason: plain(lateRow(late), "late") };
  if (p.merging?.cannot) return forWhoCan(p);
  // It may be merged, but what isn't known never looks like a pass.
  return p.late ? { ...ready, reason: plain("Approved, pushes since not known") } : ready;
}

/** Your own pull request in one line: its build, and what it needs or waits for, `state` as the status colours are. */
export type Standing = {
  build: "passed" | "failed" | "running" | null;
  last: { text: string; state: "waiting" | "done" | "error" | null } | null;
};

/** How your own pull request is doing, by the same rules as its row's reason; the build is said once. */
export function standingOf(p: InboxPull, pulls: InboxPull[]): Standing {
  const { group, reason } = yours(p, baseOf(p, pulls));
  const build = "error" in p.checks || p.checks.build === "none" ? null : p.checks.build;
  if (group === "ready" && reason?.tone === "success")
    return { build, last: { text: "Approved, ready to merge", state: "done" } };
  if (reason?.why === "building") return { build: "running", last: { text: "Approved", state: null } };
  const next = stoppedInReview(p);
  // The build says it failed, so what else there is to do follows. Nobody asked is no news on a draft.
  const said = reason?.why !== "build" ? reason : p.draft && next?.reason.why === "reviewers" ? null : next?.reason;
  if (!said) return { build, last: null };
  const yoursToDo = group === "stuck" || group === "drafts";
  return { build, last: { text: said.text, state: said.tone === "error" ? "error" : yoursToDo ? "waiting" : null } };
}

type Placed = { pull: InboxPull } & Place;

/** A review with its reason as its stack makes it: the one below goes first, and says how many wait for it. */
function inStack({ item, on, under }: Stacked<Placed>): NextPull {
  const { pull, group, reason } = item;
  const entry = { pull, group, reason, on };
  if (group !== "review" || !reason) return entry;
  // A push since your review, or how far you are, is news whatever it builds on: you have been there before.
  if (on && pull.group !== "updated" && !pull.viewed)
    return { ...entry, reason: plain(`Review ${numberOf(on)} first`, "stacked") };
  // How far you are says more, and the ones that build on it stand right under it.
  if (under === 0 || pull.viewed) return entry;
  const text = `${shortly(reason, pull)}, ${under} more ${under === 1 ? "builds" : "build"} on it`;
  return { ...entry, reason: { ...reason, text } };
}

/**
 * Every pull request with its group and reason, in the order to take them: by group, then by what is most pressing in
 * it, then the oldest, then the lowest number. One that builds on another in its group stands under it.
 */
export function byNext(pulls: InboxPull[], now: number): NextPull[] {
  const placed: Placed[] = pulls
    .map((pull) => ({ pull, ...(pull.group === "yours" ? yours(pull, baseOf(pull, pulls)) : theirs(pull, now)) }))
    .sort(
      (a, b) =>
        groupIndex(a.group) - groupIndex(b.group) ||
        a.rank - b.rank ||
        Date.parse(a.pull.created) - Date.parse(b.pull.created) ||
        a.pull.id - b.pull.id,
    );
  return NEXT_GROUPS.flatMap(({ group }) => {
    const items = placed.filter((p) => p.group === group);
    // The updates stand by whether they passed, which would part one from what it builds on.
    if (group === "deps") return items.map(({ pull, reason }) => ({ pull, group, reason, on: null }));
    return stacked(items).map(inStack);
  });
}

/** The updates that can be reviewed in one go; none when only one could. */
export function together(entries: NextPull[]): InboxPull[] {
  const passed = entries.filter((e) => e.group === "deps" && !updateStop(e.pull)).map((e) => e.pull);
  return passed.length > 1 ? passed : [];
}

const groupIndex = (group: NextGroup) => NEXT_GROUPS.findIndex((g) => g.group === group);

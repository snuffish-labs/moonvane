// MoonVane: the shared, browser-safe card and Needs you data types and `summaryOf`. Main, the renderer, the answer
// panel and IPC all import these without pulling Node or Electron into the browser bundle.

import type {
  Builds,
  Discussion,
  Discussions,
  ExplainedBuild,
  FailedBuild,
  ReviewPush,
} from "@moonvane/azure-devops/protocol";
import type { Card, ChatQuestion, ProposalCard, WaitingSurface } from "@moonvane/core/protocol";

/** A blocking DSL surface waiting for the user's reply, as Needs you holds it beside the cards. */
export type SurfaceAsk = WaitingSurface & { kind: "surface" };

/** Whatever waits on the user in a session: a card or a blocking DSL surface. */
export type Ask = Card | SurfaceAsk;

/** One card or surface waiting on the user, the session it blocks, and since when (ms since the epoch). */
export type Waiting = { sessionId: string; card: Ask; since: number };

/** A mention of you in a work item's discussion (plan DO8), until you answer it or set it aside. */
export type MentionEntry = { card: { id: string; kind: "mention" }; since: number; mention: Discussion };

/** A failed build on a branch of yours (plan DO17), until a later one passes. */
export type BuildEntry = { card: { id: string; kind: "build" }; since: number; build: ExplainedBuild };

/** One thing that waits on you: `card` says which and of what kind, `since` when it began to wait. */
export type Entry = Waiting | MentionEntry | BuildEntry;

/** How an ask left the queue: answered, allowed or trusted, denied, cancelled by its session, or left with it. */
export type Outcome = "answered" | "approved" | "denied" | "dismissed" | "expired";

/** One ask that left Needs you, as the Earlier list shows it. */
export type PastAsk = {
  /** The card's or surface's id. */
  id: string;
  /** `screen`: a vc screen, from before surfaces took their place (decision 0033). Only a kept list still has one. */
  kind: Ask["kind"] | "screen";
  /** What it asked, one line (`summaryOf`): an approval's command is left out. */
  asked: string;
  outcome: Outcome;
  /** The answer in words (an option, "Always", a denial's note), why it was cancelled, or null. */
  said: string | null;
  /** The session's name and folder when the ask left. */
  sessionName: string;
  cwd: string;
  /** The Claude Code session it ran, which opens it again; null when it closed before the session had one. */
  claudeSession: string | null;
  /** When it started waiting and when it left, in ms since the epoch. */
  since: number;
  at: number;
};

/** Serializes a single quick-pick choice as a valid `@moonvane/dsl` reply block without pulling the DSL runtime into main. */
export function quickSurfaceReply(surfaceId: string, choiceId: string): string {
  return `reply ${JSON.stringify(surfaceId)} { pick ${JSON.stringify(choiceId)} }`;
}

/** What a proposal's Start does, on its button and, as a question, in its title. */
export const startWords = ({ sessions }: ProposalCard) =>
  `Start ${sessions.length} ${sessions.length === 1 ? "session" : "sessions"}`;

/** What an entry is called in each place that shows it. */
type Words = {
  /** Its kind, at the start of its row and over the open card (board C-queue). */
  kind: string;
  /** Its row in Needs you and in the answer panel, and a card's line in the Earlier list. */
  row: string;
  /** Its line in the menu bar's menu, with an approval's command, as Allow is never a click away from one not shown. */
  menu: string;
  /** Its notification. */
  title: string;
  body: string;
};

/** `s`, or its first `n` characters with an ellipsis for the rest. */
export const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** `s` as one short line, for a menu: a command of several lines reads as one. */
const line = (s: string) => cut(s.replace(/\s+/g, " "), 60);

/** What each kind's words are made from. */
type Subject = { [K in Ask["kind"]]: Extract<Ask, { kind: K }> } & { mention: Discussion; build: ExplainedBuild };

/** Every kind of entry, and its words. */
const WORDS: { [K in keyof Subject]: (of: Subject[K]) => Words } = {
  question: ({ questions: [first, ...more] }) => ({
    kind: "Question",
    row: first?.question ?? "Question",
    menu: first ? line(first.question) : "Claude has a question",
    title: first?.header ? cut(first.header, 60) : "Claude has a question",
    body:
      more.length > 0 ? `${cut(first?.question ?? "", 160)} (+${more.length} more)` : cut(first?.question ?? "", 200),
  }),
  approval: ({ tool, detail }) => ({
    kind: "Approve",
    // Without the command, so a token in it never reaches the Earlier list or the file that keeps it.
    row: `Approve ${tool}?`,
    menu: `${tool}: ${line(detail)}`,
    title: `Claude wants to use ${tool}`,
    body: cut(detail, 200),
  }),
  trust: ({ cwd }) => ({
    kind: "Trust",
    row: "Load this folder's settings?",
    menu: "Trust this folder?",
    title: "Trust this folder?",
    body: cut(cwd, 200),
  }),
  compact: () => ({
    kind: "Compact",
    row: "Hand off or compact?",
    menu: "Hand off or compact?",
    title: "Hand off or compact?",
    body: "Claude Code held its automatic compact.",
  }),
  proposal: (card) => ({
    kind: "Proposal",
    row: `${startWords(card)}?`,
    menu: `${startWords(card)}?`,
    title: `${startWords(card)}?`,
    body: cut(card.sessions.map((s) => s.name).join(", "), 200),
  }),
  surface: ({ title, asker, confidence }) => ({
    kind: "Surface",
    row: title,
    menu: line(title),
    title: cut(title, 60),
    body: confidence ? `${asker} · ${confidence} confidence` : asker,
  }),
  mention: ({ id, comment: { author, text } }) => ({
    kind: "Mention",
    row: `${author.name}: ${text}`,
    menu: `${author.name}: ${line(text)}`,
    title: `${author.name} mentioned you on #${id}`,
    body: cut(text, 200),
  }),
  build: (build) => ({
    kind: "Build",
    row: buildWords(build),
    menu: `${build.pipeline} failed`,
    title: `The build on ${cut(build.branch, 60)} failed`,
    body: build.step && "name" in build.step ? `${build.pipeline}: ${build.step.name}` : build.pipeline,
  }),
};

const wordsFor = <K extends keyof Subject>(kind: K, of: Subject[K]): Words => WORDS[kind](of);

/** An entry's words, from the one table of them. */
export function wordsOf(entry: Entry): Words {
  if ("mention" in entry) return wordsFor("mention", entry.mention);
  if ("build" in entry) return wordsFor("build", entry.build);
  return wordsFor(entry.card.kind, entry.card);
}

/** What an entry from Azure DevOps is about: its work item or its branch. */
export const itemOf = (entry: MentionEntry | BuildEntry): string =>
  "mention" in entry ? `#${entry.mention.id}` : entry.build.branch;

/** What an entry is about, as its row says it: the session it waits in, its work item or its branch. */
export const aboutOf = (entry: Entry, sessionName: (sessionId: string) => string): string =>
  "sessionId" in entry ? sessionName(entry.sessionId) : itemOf(entry);

/** A card's one line when it is folded, and in Needs you's Earlier list. */
export const summaryOf = (card: Ask): string => wordsFor(card.kind, card).row;

/** The mentions on work items that Needs you lists (plan DO8): those written after MoonVane first read them. */
export const newMentions = (read: Discussions): Discussion[] =>
  read.state === "synced" ? read.items.filter((d) => d.mention === "new") : [];

export const mentionEntry = (d: Discussion): MentionEntry => ({
  card: { id: `mention:${d.organization}/${d.id}/${d.comment.id}`, kind: "mention" },
  since: Date.parse(d.comment.created),
  mention: d,
});

/** The failed builds on your branches that Needs you lists (plan DO17): each until a later one passes. */
export const waitingBuilds = (read: Builds): ExplainedBuild[] => (read.state === "synced" ? read.items : []);

/** Why failed builds of yours may be missing from Needs you, or null when they all came. */
export function buildsTrouble(read: Builds): string | null {
  if (read.state === "failed") return read.error;
  if (read.state !== "synced") return null;
  return read.error ?? read.failures[0]?.error ?? null;
}

/** A failed build's id among Needs you's cards; its failed jobs can run again under the same number. */
export const buildId = (b: FailedBuild) => `build:${b.organization}/${b.project}/${b.id}/${b.finished}`;

export const buildEntry = (build: ExplainedBuild): BuildEntry => ({
  card: { id: buildId(build), kind: "build" },
  since: Date.parse(build.finished),
  build,
});

/** The build in one line: what went wrong once Claude has read its log. */
export const buildWords = ({ cause, pipeline }: ExplainedBuild): string =>
  cause?.state === "read" ? `The build failed: ${cause.cause.title}` : `The build failed: ${pipeline}`;

/** A question Claude asked as plain text in a session's chat, which waits for a message to that session (decision 0064). */
export type AskedInChat = ChatAsk & { sessionId: string };

/** What a session asks in its chat, and once its coordinator left that to you, what the coordinator says of it. */
export type ChatAsk = ChatQuestion & { passedOn?: PassedOn };

/** The question a coordinator left to you, why it may not answer it, and a standing rule it suggests; null for none. */
export type PassedOn = { question: string; why: string; rule: string | null };

/** Whether a session waits for your reply in its chat: it can take one, and isn't marked done, as with a polite last "Anything else?". */
export const waitsForReply = <S extends { state: string; stoppedAt?: number; done?: true; asked?: ChatAsk }>(
  s: S,
): s is S & { asked: ChatAsk } =>
  s.asked !== undefined && s.state === "running" && s.stoppedAt === undefined && s.done !== true;

/**
 * Whether a session a coordinator started waits for your reply. Only these say so in their row and chat: the plain rule
 * can be wrong, and an ordinary session's chat is one you are in (decision 0064).
 */
export const asksYou = <S extends Parameters<typeof waitsForReply>[0] & { startedBy?: string }>(
  s: S,
): s is S & { asked: ChatAsk } => s.startedBy !== undefined && waitsForReply(s);

/** A push to the pull request a review session is for, which waits for you to open the session. */
export type WaitingPush = { sessionId: string; name: string; push: ReviewPush };

/** What a push that waits for you did: "push 3 answers 2 of 4 threads". */
export function pushWords({ iteration, answered, threads }: ReviewPush): string {
  if (answered === null) return `push ${iteration} came, and Claude couldn't read it`;
  return threads === 0
    ? `push ${iteration} came`
    : `push ${iteration} answers ${answered} of ${threads} ${threads === 1 ? "thread" : "threads"}`;
}

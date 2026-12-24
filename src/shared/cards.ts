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
import type { Card, ChatQuestion, ProposalCard, WaitingScreen, WaitingSurface } from "@moonvane/core/protocol";

/** A vc screen waiting for the user's pick, as Needs you holds it beside the cards. */
export type ScreenAsk = WaitingScreen & { kind: "screen" };

/** A blocking DSL surface waiting for the user's reply, as Needs you holds it beside the cards. */
export type SurfaceAsk = WaitingSurface & { kind: "surface" };

/** Whatever waits on the user in a session: a card, a blocking DSL surface, or a legacy vc screen. */
export type Ask = Card | ScreenAsk | SurfaceAsk;

/**
 * One card, surface, or screen waiting on the user, the session it blocks, and since when (ms since the epoch).
 */
export type Waiting = { sessionId: string; card: Ask; since: number };

/** How an ask left the queue: answered, allowed or trusted, denied, cancelled by its session, or left with it. */
export type Outcome = "answered" | "approved" | "denied" | "dismissed" | "expired";

/** One ask that left Needs you, as the Earlier list shows it. */
export type PastAsk = {
  /** The card's, surface's, or screen's id. */
  id: string;
  kind: Ask["kind"];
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

/**
 * A card's one line when it is folded, and in Needs you's Earlier list: what it asks; a screen's file; a surface's
 * title. An approval's command stays out, so a token in it never reaches the list or the file that keeps it.
 */
export function summaryOf(card: Ask): string {
  if (card.kind === "screen") return card.file;
  if (card.kind === "surface") return card.title;
  if (card.kind === "approval") return `Approve ${card.tool}?`;
  if (card.kind === "trust") return "Load this folder's settings?";
  if (card.kind === "compact") return "Hand off or compact?";
  if (card.kind === "proposal") return `${startWords(card)}?`;
  return card.questions[0]?.question ?? "Question";
}

/** The mentions on work items that Needs you lists (plan DO8): those written after MoonVane first read them. */
export const newMentions = (read: Discussions): Discussion[] =>
  read.state === "synced" ? read.items.filter((d) => d.mention === "new") : [];

/** A mention's id among Needs you's cards, by which a notice, the menu bar or the panel opens it. */
export const mentionId = (d: Discussion) => `mention:${d.organization}/${d.id}/${d.comment.id}`;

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

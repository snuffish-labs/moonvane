import type { SessionState } from "visual-companion/session-view";
import type { SessionInfo } from "../../sessions.js";
import type { RingState } from "../../ui/components/StatusRing.js";

/** What a session row says about its session: the ring and the word beside it. */
export interface SessionStatus {
  ring: RingState;
  status: string;
}

const CARD_WORDS = { approval: "Approval", question: "Question", trust: "Trust" } as const;

/** A card or a screen waiting beats a running turn: the row says what needs you first. */
export function statusOf(state: SessionState): SessionStatus {
  const card = state.cards[0];
  if (card) return { ring: "waiting", status: CARD_WORDS[card.kind] };
  if (state.inbox.length > 0) return { ring: "waiting", status: "Screen" };
  if (state.stopped || state.unreachable) return { ring: "idle", status: "Stopped" };
  if (!state.connected) return { ring: "idle", status: "Connecting" };
  if (state.busy) return { ring: "working", status: "Working" };
  return { ring: "idle", status: "Idle" };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long a session has been in its state, as the row's second line shows it: "now", "2m", "3h", "1d". */
export function ageOf(ms: number): string {
  if (ms < MINUTE) return "now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  return `${Math.floor(ms / DAY)}d`;
}

/** The project path with the home folder as `~`, on a Mac or Linux. The renderer has no Node to ask for home. */
export function shortPath(cwd: string): string {
  return cwd.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~");
}

/** The folder's own name, which names a session the user hasn't renamed. */
export function folderName(cwd: string): string {
  return cwd.split("/").filter(Boolean).at(-1) ?? cwd;
}

/** A session's name: the one the user gave it, else what Claude Code says it is about, else its folder's. */
export function nameOf(info: Pick<SessionInfo, "cwd" | "title" | "task">): string {
  return info.title ?? info.task ?? folderName(info.cwd);
}

/** A session's row from main's view of its process and, once it runs, its own state. */
export function rowStatus(process: SessionInfo["state"], state: SessionState): SessionStatus {
  if (process === "stopped") return { ring: "idle", status: "Stopped" };
  if (process === "starting") return { ring: "idle", status: "Starting" };
  return statusOf(state);
}

import type { Discussion, Discussions } from "@moonvane/azure-devops/protocol";
import type { OpenItem } from "../item/WorkItemPage.js";

export type ThreadGroups = { you: Discussion[]; others: Discussion[]; quiet: Discussion[] };

/** Whether it waits for you and you haven't said Not now. */
export const waitsForYou = (d: Discussion) => d.waits === "you" && d.mention !== "aside";

/** The discussions by who they wait for, each group in the order they came: the ones written in last first. */
export const groupThreads = (all: readonly Discussion[]): ThreadGroups => ({
  you: all.filter(waitsForYou),
  others: all.filter((d) => d.waits === "others"),
  quiet: all.filter((d) => d.waits === "nobody" || d.mention === "aside"),
});

/** How many discussions wait for you. */
export const waitingCount = (read: Discussions): number =>
  read.state === "synced" ? read.items.filter(waitsForYou).length : 0;

/** The status bar's words, and the breadcrumb's, while the Threads tab shows. */
export function threadWords(read: Discussions): { status: string; crumb: string } {
  const count = waitingCount(read);
  const waits = count === 0 ? "Nothing waits for you" : count === 1 ? "1 waits for you" : `${count} wait for you`;
  return { status: read.state === "synced" ? waits : "Nothing read yet", crumb: "Threads" };
}

const DAY = 24 * 60 * 60_000;

/** Since when something waits: the time today, "yesterday", or its day. */
function sinceOf(at: number, now: number): string {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY);
  if (days <= 0) return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return days === 1 ? "yesterday" : dayOf(new Date(at).toISOString(), now);
}

/**
 * The sentence over the list: how many wait for your answer, and since when the oldest of the comments that wait was
 * written, as each row's age says it; or how many answers you wait for.
 */
export function threadLead({ you, others }: ThreadGroups, now: number): { lead: string; rest: string | null } {
  if (you.length === 0) {
    const answers = others.length === 1 ? "1 answer" : `${others.length} answers`;
    return { lead: "Nothing waits for your answer.", rest: others.length === 0 ? null : `You wait for ${answers}.` };
  }
  // Azure DevOps may leave a comment's time out.
  const times = you.map((d) => Date.parse(d.comment.created)).filter(Number.isFinite);
  return {
    lead: `${you.length} ${you.length === 1 ? "waits" : "wait"} for your answer.`,
    rest: times.length
      ? `${you.length === 1 ? "Since" : "The oldest since"} ${sinceOf(Math.min(...times), now)}.`
      : null,
  };
}

export const itemOf = ({ organization, id, title }: Discussion): OpenItem => ({ organization, id, title });

/** What the discussion waits for, in the picked one's heading. */
export function standing(d: Discussion): string {
  if (d.mention === "aside") return `${d.with.name} mentioned you, set aside`;
  if (d.waits === "you") return `${d.with.name} ${d.comment.text.includes("?") ? "asks" : "mentioned"} you`;
  if (d.waits === "nobody") return "nobody waits for anybody";
  return d.with.you ? "you asked" : `you asked ${d.with.name}`;
}

/** When a comment was written: its weekday in the last two weeks, else its date, with the year when it is another. */
export function dayOf(iso: string, now: number): string {
  const at = new Date(iso);
  if (now - at.getTime() < 14 * DAY)
    return at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }).replace(",", "");
  const year = at.getFullYear() === new Date(now).getFullYear() ? {} : ({ year: "numeric" } as const);
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...year });
}

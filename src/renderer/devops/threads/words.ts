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

export const itemOf = ({ organization, id, title }: Discussion): OpenItem => ({ organization, id, title });

/** What the discussion waits for, in the picked one's heading. */
export function standing(d: Discussion): string {
  if (d.mention === "aside") return `${d.with.name} mentioned you, set aside`;
  if (d.waits === "you") return `${d.with.name} ${d.comment.text.includes("?") ? "asks" : "mentioned"} you`;
  if (d.waits === "nobody") return "nobody waits for anybody";
  return d.with.you ? "you asked" : `you asked ${d.with.name}`;
}

const DAY = 24 * 60 * 60_000;

/** When a comment was written: its weekday in the last two weeks, else its date, with the year when it is another. */
export function dayOf(iso: string, now: number): string {
  const at = new Date(iso);
  if (now - at.getTime() < 14 * DAY)
    return at.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" }).replace(",", "");
  const year = at.getFullYear() === new Date(now).getFullYear() ? {} : ({ year: "numeric" } as const);
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...year });
}

// Where you are in Needs you: the entry that is open and the chip picked, which ⌘J goes on from as the view shows it.

import type { DecidedEntry, Entry, PastAsk } from "../../shared/cards.js";
import type { HelpPart } from "../help/parts.js";

/** What Needs you opens one at a time and ⌘J walks; what a coordinator decided has only its row. */
export type Listed = Exclude<Entry, DecidedEntry>;
type Kind = Listed["card"]["kind"] | PastAsk["kind"];

/** The entries that open, in the list's order. */
export const listed = (queue: readonly Entry[]): readonly Listed[] =>
  queue.filter((e): e is Listed => !("decided" in e));

/** Needs you's filter chips. Trust prompts count as approvals: both ask leave to go on. */
export const FILTERS = [
  { value: "all", label: "All" },
  { value: "questions", label: "Questions" },
  { value: "approvals", label: "Approvals" },
  { value: "surfaces", label: "Surfaces" },
  { value: "plans", label: "Plans" },
  { value: "devops", label: "Work" },
  { value: "cloud", label: "Cloud" },
] as const;
export type Filter = (typeof FILTERS)[number]["value"];

/**
 * `open`: the open entry's card id, or an earlier ask's `pastName`; the first entry is open when it is null or gone.
 * `linked`: the address of the link in it that you came back to.
 */
export type NeedsYouAt = { open: string | null; filter: Filter; linked?: string | null };
export const NEEDS_YOU_START: NeedsYouAt = { open: null, filter: "all", linked: null };

/** Which chip an entry, or an earlier ask, falls under. */
const CHIP: Record<Kind, Filter> = {
  question: "questions",
  approval: "approvals",
  trust: "approvals",
  compact: "approvals",
  proposal: "approvals",
  screen: "surfaces",
  surface: "surfaces",
  plan: "plans",
  mention: "devops",
  build: "devops",
  push: "devops",
  comments: "devops",
  cloud: "cloud",
  asked: "questions",
  stuck: "questions",
};

/** Whether the filter shows the entry, or an earlier ask of its kind. */
export const fits = (card: { kind: Kind }, filter: Filter) => filter === "all" || CHIP[card.kind] === filter;

/** The entries the filter shows, in the list's order. */
export const filtered = (queue: readonly Listed[], filter: Filter): readonly Listed[] =>
  filter === "all" ? queue : queue.filter((w) => fits(w.card, filter));

/** The list's groups, in the order main lists what is in them, so J and K go down the rows as they stand. */
const GROUPS: readonly [title: string, help: HelpPart, kinds: readonly Kind[]][] = [
  [
    "Your sessions",
    "needs-you.sessions",
    ["question", "approval", "trust", "compact", "proposal", "surface", "stuck", "plan"],
  ],
  ["Mentions", "needs-you.mentions", ["mention"]],
  ["Failed builds", "needs-you.builds", ["build"]],
  ["In the cloud", "needs-you.cloud", ["cloud"]],
  ["Asked in the chat", "needs-you.asked", ["asked"]],
  ["Your reviews", "needs-you.pushes", ["push"]],
  ["Your pull requests", "needs-you.comments", ["comments"]],
];

/** The groups that hold any of `shown`, each with what it holds. */
export const groupsOf = (shown: readonly Listed[]) =>
  GROUPS.map(([title, help, kinds]) => ({
    title,
    help,
    items: shown.filter(({ card }) => kinds.includes(card.kind)),
  })).filter(({ items }) => items.length > 0);

/** What help says of the open entry; null for one whose group's heading says it. */
export const helpOf = (item: Listed): HelpPart | null => {
  if (!("sessionId" in item || "plan" in item)) return null;
  const { kind } = item.card;
  return kind === "question" || kind === "surface" ? `needs-you.${kind}` : "needs-you.card";
};

const PAST = "past-";

/** What `NeedsYouAt.open` calls an earlier ask, which a card of the same id may have left more than once. */
export const pastName = ({ id, at }: PastAsk) => `${PAST}${id}-${at}`;

/** Whether what is open is an earlier ask, so no entry that waits. */
export const isPast = (open: string | null) => open?.startsWith(PAST) === true;

/** The entry Needs you shows open: the picked one while it waits, else the first. */
export const shownCard = (queue: readonly Listed[], open: string | null): Listed | undefined =>
  queue.find((w) => w.card.id === open) ?? queue[0];

/** Needs you with `card` open: under All where the chip picked hides it, rather than another opening in its place. */
export const opening = (card: Listed["card"], { filter }: NeedsYouAt): NeedsYouAt => ({
  open: card.id,
  filter: fits(card, filter) ? filter : "all",
});

/** Needs you with the entry it shows named, so that coming back to it opens that one, whatever came meanwhile. */
export const named = (queue: readonly Entry[], at: NeedsYouAt): NeedsYouAt => ({
  ...at,
  open: isPast(at.open) ? at.open : (shownCard(filtered(listed(queue), at.filter), at.open)?.card.id ?? null),
});

/** The link you came back to in the entry `shown`; it went with its entry when that one is gone. */
export const linkIn = (shown: Entry | undefined, { open, linked }: NeedsYouAt): string | null =>
  (shown?.card.id === open && linked) || null;

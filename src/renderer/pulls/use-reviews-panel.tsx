// What the Reviews panel holds (plans RV3 and RV6b): whether it is open, the run you follow, and starting a skill.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import type { ReviewReport } from "../../shared/findings.js";
import type { ReviewSkills } from "../../shared/review-skills.js";
import { boundKeys, isBound, isKey } from "../bound-keys.js";
import { ageOf } from "../clock.js";
import { errorText } from "../error-text.js";
import { typing } from "../keys.js";
import { useLeft, useStays } from "./left.js";
import { useQuestion } from "./ReviewChat.js";
import { useRuns, useSkills } from "./runs.js";
import type { Run } from "./skill-runs.js";
import type { ReviewTab } from "./Threads.js";

const minutes = (ms: number) => Math.max(0, Math.floor(ms / 60_000));
const ago = (ms: number) => (minutes(ms) === 0 ? "just now" : `${ageOf(ms)} ago`);
export const counted = (n: number, what: string) => `${n || "No"} ${what}${n === 1 ? "" : "s"}`;
/** "3 findings · 5 min ago". */
export const foundWords = (n: number, ms: number) => `${counted(n, "finding")} · ${ago(ms)}`;

/**
 * What hides or shows the context rail. Some layouts (Swedish, German) type \ with ⌥ or ⇧, so its place on a US keyboard
 * counts too, unless what it types there is another shortcut's key.
 */
const isRailKey = ({ nativeEvent: e }: KeyboardEvent, mac: boolean) =>
  isKey(e, "pull.rail", mac) ||
  (boundKeys()["pull.rail"] === DEFAULT_KEYS["pull.rail"] &&
    e.code === "Backslash" &&
    (mac ? e.metaKey : e.ctrlKey) &&
    !(e.altKey || e.shiftKey || isBound(e, mac)));

/** What one skill found, as its row says it. `isNewest`: nothing changed since it looked. */
export type Found = { by: string; says: string; count: number; isNewest: boolean };

/** Where the panel stands. */
type Beside = {
  seeFindings: () => void;
  /** Zen mode has nothing around the change, so opening the panel leaves it. */
  zen: { on: boolean; leave: () => void };
  /** The panel lies over what it stands beside, and makes way for what it leads to. */
  isCramped: boolean;
};

/** Whether the panel is open, the run you follow in it, and starting a skill, whatever it reviews. Answers the panel for where it stands. */
export function useSkillsPanel(props: {
  open: [isOpen: boolean, setOpen: (isOpen: boolean) => void];
  /** The skill followed, and the words written there, as it was left. */
  left: { at: string | null; text: string } | null;
  runs: readonly Run[];
  /** Goes to a session; null where no sessions are, as in a review drawn alone. */
  toSession: ((id: string) => void) | null;
  read: { skills: ReviewSkills } | { error: string } | null;
  found: readonly Found[];
  start: (name: string, more: string) => Promise<unknown>;
  again: (run: Run, more: string) => Promise<unknown>;
}) {
  const { left, runs, toSession, read, found } = props;
  const [isOpen, setOpen] = props.open;
  const [at, setAt] = useState(left?.at ?? null);
  const question = useQuestion({ text: left?.text ?? "", about: null });
  const [isStarting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skills = read && "skills" in read ? read.skills.skills : [];

  const [unsent, setUnsent] = useState<ReadonlyMap<string | null, string>>(new Map());

  /** What is written to one run isn't sent to another, and is there again when you come back to it. */
  const follow = (name: string | null) => {
    if (name !== at) {
      setUnsent(new Map(unsent).set(at, question.text));
      question.setText(unsent.get(name) ?? "");
    }
    setAt(name);
  };
  /** Has a skill review, one at a time, and says whether it does. */
  const review = async (name: string, begin: () => Promise<unknown>, failed: string): Promise<boolean> => {
    if (!toSession || isStarting) return false;
    setStarting(true);
    setError(null);
    try {
      await begin();
      follow(name);
      return true;
    } catch (err) {
      setError(`${failed}: ${errorText(err)}`);
      return false;
    } finally {
      setStarting(false);
    }
  };
  const start = (name: string, more: string) => review(name, () => props.start(name, more), `Couldn't start ${name}`);
  const again = (run: Run, more = "") =>
    review(run.skill, () => props.again(run, more), `Couldn't have ${run.skill} review again`);
  return ({ seeFindings, zen, isCramped }: Beside) => ({
    /** Whether skills can start here at all. */
    isThere: toSession !== null,
    isShown: isOpen && !zen.on,
    /** It lies over the tab, for want of room beside it. */
    isOver: isOpen && !zen.on && isCramped,
    /** Opens it, or closes it. What waits for your answer shows first. */
    toggle: () => {
      if (zen.on) zen.leave();
      const waiting = runs.filter((r) => r.state === "waits");
      const asks = waiting.some((r) => r.skill === at) ? undefined : waiting[0];
      if (asks) follow(asks.skill);
      setOpen(zen.on || !isOpen || asks !== undefined);
    },
    close: () => setOpen(false),
    /** Closes where it would lie over what you go to. */
    makeWay: () => {
      if (isCramped) setOpen(false);
    },
    isKey: (e: KeyboardEvent, mac: boolean) =>
      toSession !== null && isKey(e.nativeEvent, "pull.reviews", mac) && !typing(e.target),
    /** The skill followed, or null for the list. */
    at,
    read,
    skills,
    runs,
    found,
    isStarting,
    error,
    setError,
    question,
    /** What ↵ starts, until a review ran: the skill you used last in the repository. */
    first: runs.length === 0 && found.length === 0 ? skills.find((s) => s.usedAt !== undefined)?.name : undefined,
    followed: runs.find((r) => r.skill === at) ?? null,
    start,
    again,
    follow,
    back: () => follow(null),
    openSession: (run: Run) => toSession?.(run.id),
    seeFindings,
  });
}
export type SkillsPanel = ReturnType<ReturnType<typeof useSkillsPanel>>;

/** The panel of a pull request's review. */
export function useReviewsPanel(props: {
  pull: InboxPull;
  reports: readonly ReviewReport[];
  now: number;
  onTab: (tab: ReviewTab) => void;
  zen: { on: boolean; leave: () => void };
  narrow: { narrow: boolean; cramped: boolean };
}) {
  const { pull, reports, now, onTab, zen, narrow } = props;
  const { organization, repositoryId, id } = pull;
  const left = useLeft().reviews;
  const [isOpen, setOpen] = useState(left !== null);
  const { runs, calls } = useRuns(pull);
  const read = useSkills(pull, calls, isOpen);
  const panel = useSkillsPanel({
    ...{ open: [isOpen, setOpen], left, runs, read },
    toSession: calls && calls.open,
    found: reports.map((r) => {
      const isNewest = r.commit === pull.head;
      const says = foundWords(r.findings.length, now - Date.parse(r.at));
      return {
        ...{ by: r.by, count: r.findings.length, isNewest },
        says: isNewest ? says : `${says}, before the latest push`,
      };
    }),
    start: async (name, more) => calls?.start({ organization, repositoryId, id }, name, more),
    again: async (run, more) => calls?.again(run, `/${run.skill} ${id} ${more}`.trim()),
  })({ zen, isCramped: narrow.cramped, seeFindings: () => onTab("findings") });
  const { isShown, question, at, skills, start, again, setError } = panel;
  useStays({ reviews: isOpen ? { at, text: question.text } : null });

  /**
   * Starts the skill a line such as `/team-review --strict` names, and says whether it did; null for a line that names
   * none, such as a path.
   */
  const command = (text: string): Promise<boolean> | null => {
    const [, name, more = ""] = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text) ?? [];
    if (name === undefined) return null;
    const run = runs.find((r) => r.skill === name);
    if (run) return again(run, more);
    if (skills.some((s) => s.name === name)) return start(name, more);
    setError(
      read === null
        ? "Your review skills are still being read. Try again in a moment."
        : `There is no review skill named ${name} here.`,
    );
    return Promise.resolve(false);
  };
  return {
    ...panel,
    /** What it leaves beside the diffs: no place for the context rail. */
    room: { cramped: narrow.cramped, narrow: narrow.narrow || isShown },
    /** Ask Claude's box, unless the panel has it. */
    elsewhere: (box: ReactNode) => (isShown ? null : box),
    /** Its key, and the context rail's, which has that back while the panel stands in its place. */
    keys: (mac: boolean, toggleRail: () => void) => [
      { is: (e: KeyboardEvent) => panel.isKey(e, mac), act: panel.toggle },
      { is: (e: KeyboardEvent) => isRailKey(e, mac), act: isShown ? panel.close : toggleRail },
    ],
    command,
    seeSuggestions: () => onTab("files"),
  };
}

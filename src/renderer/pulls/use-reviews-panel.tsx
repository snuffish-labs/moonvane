// What the Reviews panel holds (plan RV3): whether it is open, the run you follow, and starting a skill.

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type ReactNode, useState } from "react";
import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import type { ReviewReport } from "../../shared/findings.js";
import { boundKeys, isBound, isKey } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { typing } from "../keys.js";
import { useLeft, useStays } from "./left.js";
import { useQuestion } from "./ReviewChat.js";
import { useRuns, useSkills } from "./runs.js";
import type { Run } from "./skill-runs.js";
import type { ReviewTab } from "./Threads.js";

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

export function useReviewsPanel(props: {
  pull: InboxPull;
  reports: readonly ReviewReport[];
  onTab: (tab: ReviewTab) => void;
  /** Zen mode has nothing around the change, so opening the panel leaves it. */
  zen: { on: boolean; leave: () => void };
  /** Where the review is cramped, the panel lies over its tab, and makes way for what it leads to. */
  narrow: { narrow: boolean; cramped: boolean };
}) {
  const { pull, reports, onTab, zen, narrow } = props;
  const left = useLeft().reviews;
  const [isOpen, setOpen] = useState(left !== null);
  const [at, setAt] = useState(left?.at ?? null);
  const question = useQuestion({ text: left?.text ?? "", about: null });
  useStays({ reviews: isOpen ? { at, text: question.text } : null });
  const [isStarting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { runs, calls } = useRuns(pull);
  const read = useSkills(pull, calls, isOpen);
  const isShown = isOpen && !zen.on;
  const skills = read && "skills" in read ? read.skills.skills : [];

  /** What is written to one run isn't sent to another. */
  const follow = (name: string | null) => {
    if (name !== at) question.setText("");
    setAt(name);
  };
  const toggle = () => {
    if (zen.on) zen.leave();
    setOpen(!isShown);
  };

  /** Whether it started. */
  const start = async (name: string, more: string): Promise<boolean> => {
    if (!calls || isStarting) return false;
    setStarting(true);
    setError(null);
    const { organization, repositoryId, id } = pull;
    try {
      await calls.start({ organization, repositoryId, id }, name, more);
      follow(name);
      return true;
    } catch (err) {
      setError(`Couldn't start ${name}: ${errorText(err)}`);
      return false;
    } finally {
      setStarting(false);
    }
  };
  const again = async (run: Run, more = ""): Promise<boolean> => {
    setError(null);
    try {
      await calls?.again(run, `/${run.skill} ${pull.id} ${more}`.trim());
      follow(run.skill);
      return true;
    } catch (err) {
      setError(`Couldn't have ${run.skill} review again: ${errorText(err)}`);
      return false;
    }
  };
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
    /** Whether skills can start here at all: not where no sessions are, as in a review drawn alone. */
    isThere: calls !== null,
    isShown,
    /** It lies over the tab, for want of room beside it. */
    isOver: isShown && narrow.cramped,
    toggle,
    /** Closes where it would lie over what you go to. */
    makeWay: () => {
      if (narrow.cramped) setOpen(false);
    },
    read,
    runs,
    reports,
    isStarting,
    error,
    question,
    /** What it leaves beside the diffs: no place for the context rail. */
    room: { cramped: narrow.cramped, narrow: narrow.narrow || isShown },
    /** Ask Claude's box, unless the panel has it. */
    elsewhere: (box: ReactNode) => (isShown ? null : box),
    /** Its key, and the context rail's, which has that back while the panel stands in its place. */
    keys: (mac: boolean, toggleRail: () => void) => [
      {
        is: (e: KeyboardEvent) => calls !== null && isKey(e.nativeEvent, "pull.reviews", mac) && !typing(e.target),
        act: toggle,
      },
      { is: (e: KeyboardEvent) => isRailKey(e, mac), act: isShown ? toggle : toggleRail },
    ],
    /** What ↵ starts, until a review ran: the skill you used last in the repository. */
    first: runs.length === 0 && reports.length === 0 ? skills.find((s) => s.usedAt !== undefined)?.name : undefined,
    followed: runs.find((r) => r.skill === at) ?? null,
    start: (name: string, more: string) => void start(name, more),
    again: (run: Run) => void again(run),
    command,
    follow,
    back: () => follow(null),
    openSession: (run: Run) => calls?.open(run.id),
    seeFindings: () => onTab("findings"),
    seeSuggestions: () => onTab("files"),
  };
}

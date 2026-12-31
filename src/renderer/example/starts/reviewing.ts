// What the demonstrations of the group Reviewing Claude's changes start from.

import type { FileDiff } from "@moonvane/core";
import type { OwnReview } from "../../../shared/findings.js";
import type { SentComment } from "../../../shared/sent-comments.js";
import { allocator } from "../diff-data.js";
import { orchard } from "../file-tree-data.js";
import { changed, longFile, pictures, rename, renamed, repository, switchAdded, takesReview } from "../review-data.js";
import { list, type Start } from "../start.js";

const takesCopies = () =>
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => undefined }, configurable: true });

const lines = (files: FileDiff[]) => files.reduce((n, f) => n + f.added, 0);

const APPEARANCE = { path: "src/settings/Appearance.tsx", removed: false };
const finding = { proof: "Followed from the change.", fix: "See the comment.", verified: true, ticked: true };
/** What a review skill found in the change that added the switch. */
const reviewed = (): OwnReview => ({
  ...{ by: "team-review", at: Date.now() - 120_000, from: Date.now() - 360_000 },
  findings: [
    {
      ...{
        ...finding,
        path: APPEARANCE.path,
        line: 17,
        severity: "should-fix",
        title: "Named unlike the other choices",
      },
      ...{
        happens: "The others say theme, and this one says mode.",
        text: "Call it Dark theme, like the other choices.",
      },
    },
    {
      ...{
        ...finding,
        path: APPEARANCE.path,
        line: 18,
        severity: "minor",
        title: "The computer's setting doesn't count",
      },
      ...{ happens: "It starts light on a dark computer.", text: "Follow the computer's setting too.", ticked: false },
    },
  ],
});
/** Two comments on the switch, and what Claude answered to each. */
const ANSWERED: SentComment[] = [
  {
    ...{ ...APPEARANCE, n: 1, line: 17, before: ['        label="Dark mode"'] },
    text: "Call it Dark theme, like the other choices.",
    answer: {
      ...{ state: "fixed", text: "It is called Dark theme now." },
      changed: [{ path: APPEARANCE.path, line: 17 }],
    },
  },
  {
    ...{ ...APPEARANCE, n: 2, line: 18, before: ['        checked={theme === "dark"}'] },
    text: "Follow the computer's setting too.",
    answer: {
      ...{
        state: "disagrees",
        text: "Then the switch would show a choice nobody made. System is a choice of its own.",
      },
      changed: [],
    },
  },
];

export const starts: Record<string, () => Start> = {
  "a dark mode switch": () => {
    takesCopies();
    const { answers } = repository();
    return { data: switchAdded(), answers };
  },
  "a question about a line": () => ({
    data: switchAdded(),
    answers: repository().answers,
    happens: {
      "Claude answers": () =>
        takesReview(
          "The attribute becomes `system`, and no rule in `theme.css` matches that. So the page stays light, on a dark computer too.",
        ),
    },
  }),
  "several turns": () => {
    const { answers } = repository({
      turn: changed("Appearance.test"),
      uncommitted: changed("theme.css", "Appearance.test"),
    });
    return { data: switchAdded(), answers };
  },
  "changes since you looked": () => {
    const looked = changed("theme.css", "Appearance.test");
    const since = { added: lines(looked), removed: 0, turns: 1, at: Date.now() - 12 * 60_000 };
    return { data: switchAdded({ sinceLooked: since }), answers: repository({ looked }).answers };
  },
  "Claude changes a file again": () => {
    const { answers, change } = repository();
    return { data: switchAdded(), answers, happens: { "Claude changes it": () => change("review", renamed()) } };
  },
  "fifty files": () => ({ data: orchard }),
  "a long file": () => ({
    data: { ...orchard, diffs: longFile() },
    answers: ({ review }) => {
      review.lines = async () => allocator.pullLines ?? [];
    },
  }),
  "a new picture": () => ({ data: switchAdded({ title: "Product pictures" }, pictures()) }),
  "Claude answers your review": () => {
    const { answers, change } = repository();
    return {
      data: switchAdded(),
      answers,
      happens: {
        "Claude changes the label": () => {
          takesReview("It is called Dark theme now.");
          change("review", [rename]);
        },
        "Claude gets it": () => takesReview("Thanks. That was all of it."),
      },
    };
  },
  "a skill's findings in the chat": () => ({
    data: switchAdded({ reviews: [reviewed()] }),
    answers: repository({ review: [rename] }).answers,
    happens: { "Claude changes the label": () => takesReview("It is called Dark theme now.") },
  }),
  "answers to your review": () => {
    const { answers } = repository({ review: [rename] });
    const data = switchAdded({ comments: ANSWERED });
    return {
      data,
      answers: (bridge) => {
        answers(bridge);
        let now = ANSWERED;
        bridge.review.settle = async (_session, n) => {
          now = now.map((c) => (c.n === n ? { ...c, settled: true } : c));
          list(switchAdded({ comments: now }).sessions);
        };
      },
    };
  },
};

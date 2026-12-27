// What the demonstrations of the group Reviewing Claude's changes start from.

import type { FileDiff } from "@moonvane/core";
import { allocator } from "../diff-data.js";
import { orchard } from "../file-tree-data.js";
import { changed, longFile, pictures, rename, renamed, repository, switchAdded, takesReview } from "../review-data.js";
import type { Start } from "../start.js";

const takesCopies = () =>
  Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => undefined }, configurable: true });

const lines = (files: FileDiff[]) => files.reduce((n, f) => n + f.added, 0);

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
};

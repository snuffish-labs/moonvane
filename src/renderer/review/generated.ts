// Which changed files are generated (plan RX4, decision 0037): the review folds them into a group of their own and
// leaves them out of the viewed count, so "n of m viewed" counts only files someone reads line by line.

import type { FileDiff } from "@moonvane/core";

/**
 * EF migrations (named for the time EF made them, so hand-written migrations stay) and their model snapshot, designer
 * and source-generator output, and package lock files.
 */
const RULES = [
  /(^|\/)Migrations\/\d{14}_[^/]+\.cs$/,
  /ModelSnapshot\.cs$/,
  /\.Designer\.cs$/,
  /\.g\.cs$/,
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|packages\.lock\.json)$/,
];

/** The repository's `linguist-generated`, where its `.gitattributes` say anything, else the path rules. */
export const isGenerated = (file: Pick<FileDiff, "path" | "generated">): boolean =>
  file.generated ?? RULES.some((rule) => rule.test(file.path));

/** The files to review, then the generated ones, each in the order they came. */
export const generatedLast = (files: FileDiff[]): FileDiff[] => [
  ...files.filter((f) => !isGenerated(f)),
  ...files.filter(isGenerated),
];

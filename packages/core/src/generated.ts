// Which changed files are generated (decision 0037), by the paths tools write to: the review folds them, and neither it
// nor the pull request inbox counts them among the files to read. Page-safe.

import type { FileDiff } from "./diff.js";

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

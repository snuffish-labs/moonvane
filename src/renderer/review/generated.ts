// The review folds generated files into a group of their own and leaves them out of the viewed count (plan RX4, decision
// 0037), so "n of m viewed" counts only files someone reads line by line.

import type { FileDiff } from "@moonvane/core";
import { isGenerated } from "@moonvane/core/generated";

export { isGenerated };

/** The files to review, then the generated ones, each in the order they came. */
export const generatedLast = (files: FileDiff[]): FileDiff[] => [
  ...files.filter((f) => !isGenerated(f)),
  ...files.filter(isGenerated),
];

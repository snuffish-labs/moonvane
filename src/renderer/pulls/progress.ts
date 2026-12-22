import type { Chapter } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { isGenerated } from "../review/generated.js";
import { isViewed, type Viewed } from "../review/ReviewView.js";

/**
 * How far through a review you are (plan RX9): the files viewed and, with Claude's chapters, the minutes of those not
 * done yet. Generated files count in neither (decision 0037). `narrowed`: the files are a range of pushes, not all.
 */
export function progressOf(files: FileDiff[], chapters: Chapter[] | null, viewed: Viewed, narrowed: boolean) {
  const toRead = files.filter((f) => !isGenerated(f));
  // A chapter is done once each of its files to read is viewed, as its ring in the walkthrough is. A file outside a
  // range of pushes (Iterations' Open in Files) keeps its chapter's minutes until it was viewed in the whole diff;
  // outside the whole diff (a later push dropped it) there is nothing left to read. A "skim" chapter is 0 minutes.
  const read = (path: string) => {
    const file = files.find((f) => f.path === path);
    if (!file) return !narrowed || viewed.has(path) || isGenerated({ path });
    return isGenerated(file) || isViewed(viewed, file);
  };
  const minutesOf = (of: Chapter[]) => of.reduce((sum, c) => sum + c.minutes, 0);
  return {
    seen: toRead.filter((f) => isViewed(viewed, f)).length,
    files: toRead.length,
    /** The first file left to read, in the order given; undefined once each is viewed. */
    next: toRead.find((f) => !isViewed(viewed, f)),
    minutes: chapters && {
      left: minutesOf(chapters.filter((c) => !c.paths.every(read))),
      all: minutesOf(chapters),
    },
  };
}

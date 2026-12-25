import type { Claims } from "./feature.js";

/** What no feature claims on purpose, each with why. */
export const UNCLAIMED: readonly (Claims & { why: string })[] = [
  {
    shortcuts: ["Everywhere: Leave the text field", "Session: Leave the text field (unfocus it)"],
    why: "Esc leaves a field in every app. It is part of the fields, not something to find.",
  },
  {
    shortcuts: [
      "Screen: Leave comment or edit mode",
      "DevOps: Leave the work item for what it was opened from",
      "PR review: Back to the pull requests; in zen mode, out of it first",
    ],
    why: "The way back out of a feature. The feature itself is listed.",
  },
  {
    shortcuts: [
      "Everywhere: Step through the tabs: the palette, the shortcuts sheet, DevOps, the pull requests and a pull request's review",
      "DevOps: Step between My work, Sprint, Threads and All items",
    ],
    why: "How tabs work everywhere. What each tab shows is listed.",
  },
  {
    ...{ shortcuts: ["Everywhere: Open the Tour"], commands: ["tour"], line: ["tour"], views: ["tour"] },
    why: "The Tour shows the list, so whoever reads it is there already.",
  },
];

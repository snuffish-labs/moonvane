import type { Claims } from "./feature.js";

/** What no feature claims on purpose, each with why. */
export const UNCLAIMED: readonly (Claims & { why: string })[] = [
  {
    shortcuts: ["Everywhere: Leave the text field"],
    why: "Esc leaves a field in every app. It is part of the fields, not something to find.",
  },
  {
    shortcuts: [
      "Surface: Leave comment or edit mode",
      "DevOps: Leave the work item for what it was opened from",
      "Review: Go to the chat's message box, in a session's Review, from outside the code or from an empty question",
      "Review: Back to the pull requests; in zen mode, out of it first",
    ],
    why: "The way back out of a feature. The feature itself is listed.",
  },
  {
    shortcuts: [
      "Everywhere: Step through the tabs or filters: the palette, the shortcuts sheet, History, DevOps, the pull requests and a pull request's review",
      "DevOps: Step between My work, Sprint, Threads and All items",
    ],
    why: "How tabs work everywhere. What each tab shows is listed.",
  },
  {
    shortcuts: [
      "Everywhere: Open the Tour",
      "Everywhere: Go to a demonstration's step before or the next one, in the Tour",
      "Everywhere: Play a demonstration again, in the Tour",
      "Everywhere: Open the place where the feature is, in the Tour",
    ],
    ...{ commands: ["tour"], line: ["tour"], views: ["tour"] },
    settings: ["tourMarks"],
    why: "The Tour shows the list, so whoever reads it is there already.",
  },
];

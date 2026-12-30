// What review skills found in pull requests, as main keeps it and the review shows it (plan RV2).

import type { Finding } from "@moonvane/core/protocol";

/** The whole of what one review found: which skill did it, the commit its lines are in, and when it was handed in. */
export type ReviewReport = { by: string; commit: string; at: string; findings: Finding[] };

/** The reports on each pull request, by its key as text (`keyOf` in the window, `viewedKey` in main), newest first. */
export type ReviewReports = Record<string, ReviewReport[]>;

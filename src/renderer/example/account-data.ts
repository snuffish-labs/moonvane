import type { Severity } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { OwnFinding, OwnReview } from "../../shared/findings.js";
import { asked, edit, hello, read, run, said } from "./cart.js";

// The conversation of the session Account header, which the RV-session boards draw: one turn that split the page's header.

const MIN = 60_000;

/** The files the turn changed, with the lines it added and removed in each, as the V-Review board's changes have them. */
const CHANGED: [string, number, number][] = [
  ["docs/CHANGELOG.md", 2, 0],
  ["src/settings/AccountPage.tsx", 4, 2],
  ["src/settings/index.ts", 1, 0],
  ["src/settings/SaveCancel.tsx", 6, 1],
  ["src/settings/SplitHeader.tsx", 38, 0],
  ["tests/AccountPage.test.tsx", 22, 3],
  ["tests/SplitHeader.test.tsx", 41, 0],
];

export function accountHello(now: number) {
  const messages: UIMessage[] = [
    asked(
      "h1",
      "Split the account page's header, and keep Save and Cancel in view when the page is long.",
      now - 20 * MIN,
      14,
    ),
    {
      id: "b1",
      role: "assistant",
      parts: [
        ...["AccountPage.tsx", "Toolbar.tsx", "SaveCancel.tsx", "index.ts", "Page.tsx"].flatMap(read),
        ...CHANGED.flatMap(([path, added, removed]) => edit(path, added, removed)),
        ...run("npm test -- account", " Tests  61 passed (61)"),
        ...run("npm test", " Tests  212 passed (212)"),
        ...run("npm run typecheck"),
        said(
          "The account header is split, and Save and Cancel stay in view.\n\nThe page now has a `SplitHeader` with the title on one side and the buttons on the other. The buttons stick to the foot of the window while you scroll.",
        ),
      ],
    },
  ];
  return hello(messages);
}

const finding = (severity: Severity, title: string, path: string, line: number, more: Partial<OwnFinding> = {}) => ({
  ...{ severity, title, path, line, ticked: severity !== "minor", verified: true },
  ...{ happens: `${title}.`, proof: "Followed from the change.", fix: "See the comment.", text: `${title}.` },
  // The lines of the changes' other files are blank.
  before: [""],
  ...more,
});

/** What a review skill found in that session's changes, two minutes ago. */
export const accountReview = (now: number): OwnReview => ({
  by: "team-review",
  at: now - 2 * MIN,
  from: now - 5 * MIN,
  findings: [
    finding("blocking", "The buttons cover the last field", "src/settings/AccountPage.tsx", 45, {
      happens: "On a short window the sticky buttons lie over Security, and its last field can't be reached.",
      proof: "Followed from `SaveCancel.tsx:6`, which is sticky at every height.",
      fix: "Give the page room at its foot, as tall as the buttons.",
      before: ["        actions={<SaveCancel sticky />}"],
      text: "On a short window the sticky buttons cover the last field. Give the page room at its foot, as tall as they are.",
    }),
    finding("should-fix", "Esc throws away what was typed", "src/settings/SaveCancel.tsx", 4),
    finding("should-fix", "No test for a page that scrolls", "tests/AccountPage.test.tsx", 12),
    finding("minor", "The changelog doesn't name the page", "docs/CHANGELOG.md", 1, { verified: false }),
  ],
});

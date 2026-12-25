// The cloud sessions of the boards CL-*, as main lists them.

import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import type { BridgeData } from "./bridge.js";
import { beforeCoordinator, clockAt } from "./coordinator-data.js";

/** A cloud session's row: opened from shop-web, on the branch `claude/<slug>`. */
export function cloudRow(slug: string, name: string, openedAt: number, rest: Partial<CloudRow> = {}): CloudRow {
  return {
    ...{ id: `cloud-${slug}`, name, repository: "acme/shop-web", folder: "/Users/me/code/shop-web" },
    task: slug === "csv" ? "Add a CSV export to the report list. Follow the PDF export and add tests." : `${name}.`,
    ...{ branch: `claude/${slug === "csv" ? "csv-export" : slug}`, from: "main", openedAt },
    ...{ pushed: null, pull: null, home: null, readAt: clockAt(9, 2), failed: null, unread: null },
    ...rest,
  };
}
export const pushedAt = (at: number, commits: number, lines = { added: 40, removed: 6 }) => ({
  ...{ sha: "3f9c2a1", subject: "Its newest commit", at },
  ahead: { commits, ...lines },
});
export const cloudPull = (number: number) => ({
  ...{ number, url: `https://github.com/acme/shop-web/pull/${number}`, draft: true, said: null },
});
export const csvPushed = { ...pushedAt(clockAt(9, 14), 2), subject: "Export the report list as CSV" };
export const linterDone = cloudRow("eslint-10", "Upgrade the linter", clockAt(7, 5), {
  pushed: pushedAt(clockAt(7, 50), 4, { added: 212, removed: 20 }),
  pull: { ...cloudPull(479), said: { what: "done", text: "ESLint 10 is in, and lint passes.", at: clockAt(7, 52) } },
});

/** The CSV session asks on its pull request (board CL-asks). */
export const cloudAsks: BridgeData = {
  ...beforeCoordinator,
  cloud: [
    cloudRow("csv", "CSV export for reports", clockAt(9, 2), {
      pushed: { ...csvPushed, at: clockAt(9, 10) },
      pull: {
        ...cloudPull(482),
        said: {
          what: "asks",
          text: "Should the export include archived reports?\n\nThey are 40% of the rows, and the PDF export leaves them out.",
          at: clockAt(9, 14),
        },
      },
    }),
    linterDone,
  ],
};

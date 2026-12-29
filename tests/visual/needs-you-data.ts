import type { NewComment } from "@moonvane/azure-devops/protocol";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { changeToAllow } from "../../src/renderer/example/change-data.js";
import { discussions } from "../../src/renderer/example/thread-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import type { PastAsk } from "../../src/shared/cards.js";
import { now, past } from "./compare-data.js";
import { azurePulls } from "./github-data.js";
import { needsInPlaces } from "./place-data.js";

const HOUR = 3_600_000;
const base = needsInPlaces(now);

const comment = (
  thread: number,
  path: string | null,
  line: number | null,
  author: string,
  text: string,
): NewComment => ({
  ...{ organization: "shop", repositoryId: "r1", pull: 1507, title: "Show why a refund failed", comment: 1 },
  ...{ thread, path, line, author, text, published: new Date(now - 20 * HOUR).toISOString() },
});
const comments = [
  comment(
    ...([4, null, null, "Jonas B."] as const),
    "A refund can fail twice in a row. Should the second reason replace the first, or should both show? #9052 says that support reads the history.",
  ),
  comment(
    ...([5, "src/refunds/RefundTable.tsx", 48, "Jonas B."] as const),
    "The reason has no `aria-label`, so a screen reader reads only the icon. The same way as **Remove** on that row would do:\n\n```tsx\naria-label={`Why it failed: ${reason}`}\n```",
  ),
  comment(
    ...([6, "src/refunds/refund-reasons.ts", 88, "Jonas B."] as const),
    "There is no test for when the provider answers late. Suggestion: one where `publishBatch` throws, that checks that `run` ends and that `reasonSentOn` is kept. See [`keepsRunCompleted`](https://example.test).",
  ),
  comment(
    ...([7, "src/refunds/RefundTemplate.ts", 106, "Jonas B."] as const),
    "No test removes every reason (`reasons = []`), neither here nor end to end.",
  ),
  comment(8, null, null, "Mira K.", "`GLOSSARY.md` lists the reminders for a refund, but the new one is missing."),
];

const item = (id: number) => `<a href="https://dev.azure.com/shop/Payments/_workitems/edit/${id}">#${id}</a>`;
/** The first mention names two other items, as Azure DevOps writes them. */
const talks = base.talks.map((talk) => {
  if (talk.id !== 9012) return talk;
  const words =
    "@Sam N. Good! But the clean-up happens in #9052 and not in #9047. It is fine that the settings stay on the category";
  const text = `<p>@Sam N. Good! But the clean-up happens in ${item(9052)} and not in ${item(9047)}. It is fine that the settings stay on the category until the last order that uses them is gone. Better still if closed shops count too.</p>`;
  return {
    ...talk,
    comment: { ...talk.comment, text: words },
    comments: talk.comments.map((c) => ({ ...c, text: { format: "html" as const, text } })),
  };
});

const left = (hours: number, sessionName: string, asked: string, said: string | null, more: Partial<PastAsk> = {}) => ({
  ...{ id: `p${hours}`, kind: "surface" as const, outcome: "answered" as const, asked, said, sessionName },
  ...{ cwd: "/Users/me/Projects/atlas", claudeSession: `c${hours}` },
  ...{ since: now - (hours + 1) * HOUR, at: now - hours * HOUR },
  ...more,
});

/** What waits on the NY boards: a question, an edit and a folder's settings, three mentions, and comments on a pull request of yours. */
export const needsYou: BridgeData = withEntries({
  ...{ past, decisions: "[]", diffs: [], sessions: base.sessions },
  earlier: [
    left(2, "Free issues", "Pick the issues to start", "2404"),
    left(5, "shop-api", "Load this folder's settings?", null, { kind: "trust", outcome: "approved" }),
    left(7, "Refund reasons", "Placement of the reason: pick one", "under the row"),
    left(26, "Refund reasons", "Which provider first?", "Both", { kind: "question" }),
    left(30, "Settings docs", "Approve Bash?", null, { kind: "approval", outcome: "denied" }),
    left(50, "Coordinates in search", "Pick something", "reply"),
  ],
  inbox: {
    ...{ state: "synced", at: new Date(now).toISOString() },
    ...{ pulls: azurePulls(now), failures: [], error: null },
  },
  waiting: [
    ...base.waiting.slice(0, 1),
    ...changeToAllow(now, false)
      .waiting.slice(0, 1)
      .map((waits) => ({ ...waits, sessionId: "2", since: now - 9 * 60_000 })),
    {
      ...{ sessionId: "3", since: now - 5 * 60_000 },
      card: {
        ...{ id: "t", kind: "trust", cwd: "/r" },
        settings: { files: [".claude/settings.json"], hooks: [], mcpServers: [], unreadable: [] },
      },
    },
  ],
  comments,
  discussions: discussions(talks),
});

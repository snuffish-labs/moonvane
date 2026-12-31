import type { InboxPull, NewComment } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { changeToAllow } from "../../src/renderer/example/change-data.js";
import { ITEMS } from "../../src/renderer/example/item-data.js";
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
const before = (id: number, name: string, text: string, you = false) => ({
  ...{ id, author: { name, ...(you && { you: true as const }) }, edited: false },
  ...{ text: { format: "markdown" as const, text }, created: new Date(now - (200 - id) * HOUR).toISOString() },
});
/** What was said on #9012 before the mention, for the third part of a wide window. */
const EARLIER = [
  before(101, "Jonas B.", "Can the number of tries be a setting? Support will ask for it."),
  before(102, "Sam N.", "Yes, it is one now.", true),
  before(103, "Mikael S.", "The texts for the email are in the sheet, in all three languages."),
];

/** The first mention names two other items, as Azure DevOps writes them. */
const talks = base.talks.map((talk) => {
  if (talk.id !== 9012) return talk;
  const words =
    "@Sam N. Good! But the clean-up happens in #9052 and not in #9047. It is fine that the settings stay on the category";
  const text = `<p>@Sam N. Good! But the clean-up happens in ${item(9052)} and not in ${item(9047)}. It is fine that the settings stay on the category until the last order that uses them is gone. Better still if closed shops count too.</p>`;
  return {
    ...talk,
    comment: { ...talk.comment, text: words },
    comments: [
      ...EARLIER,
      ...talk.comments
        .filter((c) => c.id === talk.comment.id)
        .map((c) => ({ ...c, text: { format: "html" as const, text } })),
    ],
  };
});

const left = (hours: number, sessionName: string, asked: string, said: string | null, more: Partial<PastAsk> = {}) => ({
  ...{ id: `p${hours}`, kind: "surface" as const, outcome: "answered" as const, asked, said, sessionName },
  ...{ cwd: "/Users/me/Projects/atlas", claudeSession: `c${hours}` },
  ...{ since: now - (hours + 1) * HOUR, at: now - hours * HOUR },
  ...more,
});

type Turn = { asked: string; said: string; edits?: [path: string, added: number, removed: number][] };
/** What a session says as the window connects to it: one turn, whose edits add and take away as many lines. */
const told = (id: string, cwd: string, { asked, said, edits = [] }: Turn) => {
  const lines = (n: number, word: string) => Array.from({ length: n }, (_, i) => `${word} ${i}`).join("\n");
  const parts = edits.flatMap(([path, added, removed], i) => [
    {
      ...{ type: "tool-call", id: `${id}-e${i}`, name: "Edit", state: "input-complete" },
      arguments: JSON.stringify({
        file_path: `${cwd}/${path}`,
        ...{ old_string: lines(removed, "old"), new_string: lines(added, "new") },
      }),
    },
    { type: "tool-result", toolCallId: `${id}-e${i}`, content: "Done", state: "complete" },
  ]);
  return {
    ...{ type: "hello", auth: "subscription", threadId: `thread-${id}`, cards: [], openScreens: [], busy: true },
    ...{ context: { cwd, forkOf: null, sessionId: null }, handover: null, stopped: false },
    messages: [
      { id: `${id}-1`, role: "user", parts: [{ type: "text", content: asked }] },
      { id: `${id}-2`, role: "assistant", parts: [...parts, { type: "text", content: said }] },
    ],
  };
};
const cwdOf = (id: string) => base.sessions.find((s) => s.id === id)?.cwd ?? "/r";

const context = (from: number, lines: string[], added: number): FileDiff["hunks"] => [
  {
    ...{ oldStart: from, oldLines: lines.length - 1, newStart: from, newLines: lines.length, section: "" },
    lines: lines.map((text, i) => {
      const n = from + i;
      if (n === added) return { kind: "add", text, new: n };
      return { kind: "context", text, new: n, old: n < added ? n : n - 1 };
    }),
  },
];
const changed = (path: string, hunks: FileDiff["hunks"]): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path, hunks },
});
/** The code the comments are on. */
const refundDiffs = [
  changed(
    "src/refunds/RefundTable.tsx",
    context(
      45,
      [
        "<tr>",
        "  <td>",
        "    <ReasonIcon reason={reason} />",
        "    <span>{shortOf(reason)}</span>",
        "  </td>",
        "</tr>",
      ],
      48,
    ),
  ),
  changed(
    "src/refunds/refund-reasons.ts",
    context(
      85,
      [
        "export async function run(batches: Batch[]) {",
        "  for (const batch of batches) {",
        "    const sent = await publishBatch(batch);",
        "    if (sent.late) return reasonSentOn;",
        "  }",
        "}",
      ],
      88,
    ),
  ),
  changed(
    "src/refunds/RefundTemplate.ts",
    context(
      104,
      ["", "export const clear = (template: Template) =>", "  save({ ...template, reasons: [] });", ""],
      106,
    ),
  ),
];

/** The pull request the comments are on, as the list has it. */
const commentedPull = (all: InboxPull[]): InboxPull[] => {
  const [like] = all.filter((p) => p.group === "yours");
  if (!like) throw new Error("PL-list has no pull request of yours");
  const [first, second] = [10, 0].map((vote, i) => ({ id: `v${i}`, name: ["Mira K.", "Jonas B."][i] ?? "", vote }));
  return [
    {
      ...{ ...like, organization: "shop", repositoryId: "r1", repository: "shop-api", id: 1507 },
      ...{ title: "Show why a refund failed", source: "refund-reasons", target: "main", conflicts: false },
      reviewers: [first, second].flatMap((r) => (r ? [{ ...r, vote: r.vote as 10 | 0, required: false }] : [])),
      comments: { open: 5, yours: { answered: 0, all: 0 } },
    },
    ...all,
  ];
};

const near = (id: number, title: string) => ({ ...ITEMS["item-bug"], id, title, description: null });

/** What waits on the NY boards: a question, an edit and a folder's settings, three mentions, and comments on a pull request of yours. */
export const needsYou: BridgeData = withEntries({
  around: {
    before: [
      { role: "user", text: "Show why a refund failed in the order list, so support doesn't have to open the log." },
      {
        role: "assistant",
        text: "The provider sends a reason with each failed refund. The list has room for it in two places, and they read quite differently.",
      },
    ],
    after: [
      {
        role: "assistant",
        text: "Under the row it is. The reason stands in the quiet text colour, and only on refunds that failed.",
      },
    ],
  },
  ...{ past, decisions: "[]", diffs: [], sessions: base.sessions },
  earlier: [
    left(2, "Free issues", "Pick the issues to start", "2404"),
    left(5, "shop-api", "Load this folder's settings?", null, { kind: "trust", outcome: "approved" }),
    left(7, "Refund reasons", "Placement of the reason: pick one", "under the row", {
      ...{ kind: "question", cwd: "/Users/me/work/shop-api", since: now - 7 * HOUR - 4 * 60_000 },
    }),
    left(26, "Refund reasons", "Which provider first?", "Both", { kind: "question" }),
    left(30, "Settings docs", "Approve Bash?", null, { kind: "approval", outcome: "denied" }),
    left(50, "Coordinates in search", "Pick something", "reply"),
  ],
  inbox: {
    ...{ state: "synced", at: new Date(now).toISOString() },
    ...{ pulls: commentedPull(azurePulls(now)), failures: [], error: null },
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
  pullDiffs: refundDiffs,
  items: {
    9012: ITEMS.item,
    9052: near(9052, "Refund webhook writes the first six digits of the card to the log"),
    9047: near(9047, "Show VAT per line on the receipt email"),
  },
  said: {
    "1": [
      told("1", cwdOf("1"), {
        asked: "Let people paste a place's coordinates into the search.",
        said: "I found how the search reads what you type. It splits on spaces, so `59.33, 18.07` is looked for as two words. I can read decimal degrees before that split.\n\nDegrees and minutes need a parser of their own, about 60 lines with tests.",
        edits: [
          ["src/search/parse-place.ts", 31, 0],
          ["src/search/search.ts", 4, 1],
        ],
      }),
    ],
    "2": [
      told("2", cwdOf("2"), {
        asked: "Round the order's VAT once, not on every line.",
        said: "The VAT is rounded on each line, so the total drifts. I round the sum once, then share what is left over between the lines.",
        edits: [
          ["src/cart/split-vat.ts", 18, 0],
          ["src/cart/vat.test.ts", 24, 0],
        ],
      }),
    ],
  },
});

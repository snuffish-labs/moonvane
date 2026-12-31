import type { FileDiff } from "@moonvane/core";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { Pane, Workspace } from "../../shared/workspaces.js";
import type { BridgeData } from "./bridge.js";
import { hello, start as shop } from "./demo-data.js";

// The sessions in the demonstrations of the group Sidebar and workspaces: a made-up shop's, none of which waits.

const now = Date.now();
export const MIN = 60_000;
/** Each session's name and folder, what you asked and what Claude last said. */
const SESSIONS: readonly [title: string, folder: string, asked: string, said: string][] = [
  [
    "Refund emails",
    "shop-web",
    "Say why in the refund email",
    "The email now gives the reason, in the words support picked. A refund without a reason keeps the old text.",
  ],
  [
    "Webhook retries",
    "shop-api",
    "Retry webhooks that fail",
    "A webhook that fails is tried again after one minute, ten minutes and an hour. After that it goes in the log.",
  ],
  [
    "Cart totals",
    "shop-web",
    "Why is the total off by a cent?",
    "Each line was rounded before the sum. The cart now rounds once, at the end, as the invoice does.",
  ],
  [
    "Gift cards",
    "shop-web",
    "Plan how gift cards work",
    "A gift card is a payment, not a discount, so VAT stays right. What is left on it stays for the next order.",
  ],
  [
    "Stock count",
    "warehouse",
    "The stock count drifts, find out why",
    "Returns were added twice: once at the desk and once in the nightly import. The import now skips them.",
  ],
  [
    "Label printer",
    "warehouse",
    "Print labels in batches",
    "Labels go to the printer twenty at a time, so a jam costs one batch and not the whole run.",
  ],
];

/** The window's data with the first `count` of the sessions, each with what `more` says of it. */
function shopWith(count: number, workspaces: Workspace[], more: Partial<SessionInfo>[] = []): BridgeData {
  const open = SESSIONS.slice(0, count).map(([title, folder, asked, said], i) => {
    const cwd = `/Users/me/Projects/${folder}`;
    const first = hello(cwd, asked, 40_000 + i * 9_000, false);
    const answer = { id: "a1", role: "assistant", parts: [{ type: "text", content: said }] };
    const info: SessionInfo = { id: String(i + 1), title, cwd, state: "running", startedAt: now - (i + 1) * 9 * MIN };
    return { info: { ...info, ...more[i] }, says: { ...first, messages: [...first.messages, answer] } };
  });
  return {
    ...shop,
    workspaces,
    sessions: open.map(({ info }) => info),
    said: Object.fromEntries(open.map(({ info, says }) => [info.id, [says]])),
  };
}

const pane = (id: string, ...tabs: [string, ...string[]]): Pane => ({ kind: "pane", id, tabs, active: tabs[0] });
const alone = (id: string): Workspace => ({ id: `w${id}`, root: pane(`p${id}`, id), focus: id });

/** Three sessions, each in a row of its own. */
export const three = (more?: Partial<SessionInfo>[]) => shopWith(3, ["1", "2", "3"].map(alone), more);

/** Two sessions, the first over those it started: a review, and the one it handed off to with a review of its own. */
export const started = (): BridgeData => {
  const its: Partial<SessionInfo>[] = [
    { link: "refund-emails" },
    {},
    { title: "team-review", childOf: "1" },
    { childOf: "1" },
    { title: "team-review", childOf: "4" },
  ];
  return shopWith(5, [{ id: "w1", root: pane("p1", "1", "3", "4", "5"), focus: "1" }, alone("2")], its);
};

/** Six sessions, of which you are done with a review and one marked done, never used one, and left one for days. */
export const doneWith = (): BridgeData => {
  const DAY = 24 * 60 * MIN;
  const workLeft = { files: 0, commits: 0 };
  const ago = (ms: number) => ({ turns: 3, activeAt: now - ms, workLeft });
  const review = { by: "team-review", at: now - 120 * MIN, from: now - 130 * MIN, findings: [], over: true as const };
  const its: Partial<SessionInfo>[] = [
    { ...ago(20 * MIN), link: "refund-emails", reviews: [review] },
    { ...ago(2 * DAY), done: true },
    {
      ...{ title: "team-review Refund emails", childOf: "1", ...ago(120 * MIN) },
      skill: { name: "team-review", of: "refund-emails" },
    },
    ago(35 * MIN),
    { title: "New shelf labels", activeAt: now - 3 * DAY, workLeft },
    ago(4 * DAY),
  ];
  const rows = [{ id: "w1", root: pane("p1", "1", "3"), focus: "1" }, ...["2", "4", "5", "6"].map(alone)];
  return shopWith(6, rows, its);
};

/** Six sessions in three rows: two as tabs, one alone and three side by side. */
export const six = (): BridgeData =>
  shopWith(6, [
    { id: "group", root: pane("g", "1", "4"), focus: "1" },
    alone("2"),
    {
      id: "split",
      root: {
        ...{ kind: "split", id: "s1", dir: "row", ratio: 0.5, a: pane("a", "3") },
        b: { kind: "split", id: "s2", dir: "col", ratio: 0.5, a: pane("b", "5"), b: pane("c", "6") },
      },
      focus: "3",
    },
  ]);

/** The file two of the sessions changed, as Review shows one of them. */
export const total: FileDiff = {
  ...{ path: "src/cart/total.ts", status: "modified", binary: false, added: 1, removed: 1, blob: "blob-total" },
  hunks: [
    {
      ...{ oldStart: 1, oldLines: 3, newStart: 1, newLines: 3, section: "" },
      lines: [
        { kind: "context", text: "export function total(lines: Line[]) {", old: 1, new: 1 },
        { kind: "del", text: "  return lines.reduce((sum, l) => sum + round(l.price * l.count), 0);", old: 2 },
        { kind: "add", text: "  return round(lines.reduce((sum, l) => sum + l.price * l.count, 0));", new: 2 },
        { kind: "context", text: "}", old: 3, new: 3 },
      ],
    },
  ],
};

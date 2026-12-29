import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { BridgeData } from "./bridge.js";

// The SR boards' made-up sessions: 3, 10 and 25 of them, and from 10 a group, a split and a coordinator's three.

const now = Date.now();
const MIN = 60_000;
const HOUR = 60 * MIN;
const NAMES: readonly [title: string, folder: string][] = [
  ["Login redirect loop", "shop-api"],
  ["Date filter on reports", "shop-web"],
  ["Cart total rounding", "shop-web"],
  ["Export to PDF", "shop-web"],
  ["Receipt emails twice", "shop-api"],
  ["Upgrade dependencies", "shop-api"],
  ["Search results empty", "shop-web"],
  ["Webhook retries", "payments"],
  ["Checkout on small phones", "shop-web"],
  ["Refund rules", "payments"],
  ["Tidy the dotfiles", "dotfiles"],
  ["Currency on invoices", "payments"],
  ["Product photos slow", "shop-web"],
  ["Stock count drifts", "warehouse"],
  ["Label printer driver", "warehouse"],
  ["Address autocomplete", "shop-web"],
  ["Nightly backup check", "infra"],
  ["Flaky checkout test", "shop-web"],
  ["Move to Postgres 18", "infra"],
  ["Gift cards", "payments"],
  ["Dark mode for emails", "shop-web"],
  ["Rate limit exports", "shop-api"],
  ["Pick list order", "warehouse"],
  ["Two-step sign-in", "shop-api"],
  ["Release notes", "docs"],
];
const DONE = ["4", "11", "12", "17"];
const WORKING = ["2", "7", "8", "14", "21"];
const LED = ["4", "7", "9"];

const LINE =
  "The date filter reads the day in the browser's time zone and the server reads it in UTC, so a report made late in the evening lands on the next day. I moved both to the shop's own time zone and added a test for the hour around midnight.";

const question = (id: string) => ({
  id,
  kind: "question" as const,
  questions: [
    {
      question: "Which time zone should the filter use?",
      header: "Time zone",
      multiSelect: false,
      options: ["The shop's", "The visitor's"].map((label) => ({ label, description: "" })),
    },
  ],
});
const CARDS = { "1": question("c1"), "3": question("c3") };

const hello = ({ id, title, cwd }: SessionInfo) => ({
  type: "hello",
  auth: "subscription",
  threadId: id,
  context: { cwd, forkOf: null, sessionId: null },
  messages: [
    { id: `u${id}`, role: "user", parts: [{ type: "text", content: `Can you look at this: ${title}?` }] },
    { id: `a${id}`, role: "assistant", parts: [{ type: "text", content: Array(12).fill(LINE).join("\n\n") }] },
  ],
  cards: Object.entries(CARDS).flatMap(([of, card]) => (of === id ? [card] : [])),
  openScreens: [],
  busy: WORKING.includes(id),
});

const pane = (id: string, ...tabs: [string, ...string[]]) => ({ kind: "pane" as const, id, tabs, active: tabs[0] });
const alone = (id: string) => ({ id: `w${id}`, root: pane(`p${id}`, id), focus: id });

/** The window's data with the first `count` of the sessions. */
export function railData(count: number): BridgeData {
  const joined = count >= 10;
  const sessions: SessionInfo[] = NAMES.slice(0, count).map(([title, folder], i) => {
    const id = String(i + 1);
    return {
      id,
      title,
      cwd: `/Users/me/code/${folder}`,
      state: "running",
      startedAt: now - (i + 1) * HOUR,
      ...(DONE.includes(id) ? { done: true as const } : {}),
      ...(joined && LED.includes(id) ? { startedBy: "co", branch: { name: `lanes/${id}`, pushed: false } } : {}),
    };
  });
  const rest = sessions.map((s) => s.id).slice(10);
  const workspaces = joined
    ? [
        { id: "group", root: pane("g", "1", "6"), focus: "1" },
        ...["2", "3"].map(alone),
        { id: "led", root: pane("l", "co", ...LED), focus: "co" },
        {
          id: "split",
          root: {
            kind: "split" as const,
            id: "s1",
            dir: "row" as const,
            ratio: 0.5,
            a: pane("a", "8"),
            b: {
              kind: "split" as const,
              id: "s2",
              dir: "col" as const,
              ratio: 0.5,
              a: pane("b", "10"),
              b: pane("c", "5"),
            },
          },
          focus: "8",
        },
        ...rest.map(alone),
      ]
    : sessions.map((s) => alone(s.id));
  if (joined) {
    sessions.push({
      id: "co",
      title: "Coordinator · shop-web",
      cwd: "/Users/me/code/shop-web",
      state: "running",
      startedAt: now - 3 * HOUR,
      link: "a7d20c4e",
      coordinator: { mode: null, model: null },
    });
  }
  return {
    past: [],
    sessions,
    waiting: Object.entries(CARDS).map(([sessionId, card]) => ({ sessionId, card, since: now - 4 * MIN })),
    inbox: { state: "signed-out" },
    diffs: [],
    workspaces,
    said: Object.fromEntries(sessions.map((s) => [s.id, [hello(s)]])),
  };
}

import type { SurfaceSnapshotItem } from "@moonvane/core";
import { extractSurfaceSummary, type JsonObject, parseAndValidateSurface, parseReply } from "@moonvane/dsl";
import type { Waiting } from "../../shared/cards.js";
import { SURFACE_EVENTS } from "../session/surface-store.js";
import type { BridgeData } from "./bridge.js";
import { FOLDER, hello, start } from "./demo-data.js";
import { queue, say } from "./start.js";

// The surfaces Claude opens in the demonstrations of the group Answers on the stage: a made-up shop's questions.

/** The session they are in, the first in the sidebar. */
const SESSION = "1";

/** A surface as the session host sends it, from what Claude wrote. */
export function surface(dsl: string, data: JsonObject = {}, rest: Partial<SurfaceSnapshotItem> = {}) {
  const read = parseAndValidateSurface(dsl);
  if (!read.surface) throw new Error(`An example's surface doesn't parse: ${JSON.stringify(read.diagnostics)}`);
  const summary = extractSurfaceSummary(read.surface);
  const item: SurfaceSnapshotItem = {
    ...{ id: summary.id, rev: 1, surface: read.surface, summary, data, asker: { kind: "main" }, openedAt: Date.now() },
    ...rest,
  };
  return { dsl, item };
}
type Surface = ReturnType<typeof surface>;

const chunk = (value: object) => ({ type: "chunk", chunk: { ...value, timestamp: Date.now() } });
const opened = ({ item }: Surface) => chunk({ type: "CUSTOM", name: SURFACE_EVENTS.OPEN, value: item });

/** A surface that holds Claude up, as main has it in Needs you. */
const inQueue = ({ item }: Surface): Waiting => ({
  ...{ sessionId: SESSION, since: item.openedAt },
  card: {
    ...{ kind: "surface", id: item.id, title: item.summary.title, slot: item.summary.slot, asker: "Main" },
    ...{ confidence: item.summary.confidence, recommended: item.summary.recommended, multi: false },
    ...{ choices: item.summary.choices.map(({ id, title }) => ({ id, title })), openedAt: item.openedAt },
  },
});

/** The start's window with a session in which you asked `asked`, and Claude showed `surfaces` and said `answer`. */
export function onStage(title: string, asked: string, answer: string | null, ...surfaces: Surface[]): BridgeData {
  const waits = surfaces.filter((s) => s.item.summary.wait);
  const first = hello(FOLDER, asked, 84_000, answer === null);
  const parts: object[] = surfaces.flatMap(({ dsl }, i) => [
    {
      ...{ type: "tool-call", id: `open-${i}`, name: "mcp__moonvane__surface_open", state: "input-complete" },
      ...{ arguments: JSON.stringify({ dsl }), input: { dsl } },
    },
    ...(answer === null ? [] : [{ type: "tool-result", toolCallId: `open-${i}`, content: "", state: "complete" }]),
  ]);
  if (answer !== null) parts.push({ type: "text", content: answer });
  const messages = parts.length > 0 ? [...first.messages, { id: "a1", role: "assistant", parts }] : first.messages;
  return {
    ...start,
    waiting: waits.map(inQueue),
    sessions: start.sessions.map((s) => (s.id === SESSION ? { ...s, title } : s)),
    said: { ...start.said, [SESSION]: [{ ...first, messages }, ...surfaces.map(opened)] },
  };
}

let calls = 0;
/** Claude writes a surface and opens it, a piece of its source at a time as it does. */
export function shows(one: Surface): void {
  const call = { toolCallId: `shows-${++calls}`, toolCallName: "mcp__moonvane__surface_open" };
  const args = JSON.stringify({ dsl: one.dsl, data: one.item.data });
  say(SESSION, chunk({ type: "TOOL_CALL_START", ...call, parentMessageId: "a1" }));
  for (let at = 0; at < args.length; at += 200)
    say(SESSION, chunk({ type: "TOOL_CALL_ARGS", ...call, delta: args.slice(at, at + 200) }));
  say(
    SESSION,
    chunk({ type: "TOOL_CALL_END", ...call, input: { dsl: one.dsl, data: one.item.data } }),
    opened(one),
    chunk({ type: "TOOL_CALL_RESULT", ...call, messageId: `r-${call.toolCallId}`, content: "" }),
  );
}

/** What the window said to the session, for the answer the session host would give. */
function heard(type: string): Record<string, unknown> {
  const all = (window as unknown as { heard: [string, Record<string, unknown>][] }).heard;
  const last = all.findLast(([to, said]) => to === SESSION && said.type === type);
  if (!last) throw new Error("The session never heard from the surface.");
  return last[1];
}

/** The session host takes the reply that was sent, closes its surface, and Claude goes on with what `then` makes of it. */
export function takesReply(then: (picks: string[], reply: string) => string): void {
  const { id, reply } = heard("surface-reply");
  const picks = parseReply(String(reply)).reply?.pick ?? [];
  queue([]);
  const messageId = `then-${++calls}`;
  say(
    SESSION,
    chunk({ type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value: { id, status: "sent", picks } }),
    chunk({ type: "TOOL_CALL_RESULT", toolCallId: "open-0", messageId: `r-${messageId}`, content: "" }),
    chunk({ type: "TEXT_MESSAGE_START", messageId, role: "assistant" }),
    chunk({ type: "TEXT_MESSAGE_CONTENT", messageId, delta: then(picks, String(reply)) }),
    chunk({ type: "TEXT_MESSAGE_END", messageId }),
  );
}

/** The session host puts a new value in a surface's data, as it does when a feed changed. */
export function feeds(id: string, path: string, value: unknown): void {
  say(SESSION, chunk({ type: "STATE_DELTA", delta: [{ op: "add", path: `/surfaces/${id}${path}`, value }] }));
}
/** The same, once Refresh was pressed on it. */
export function refreshes(id: string, path: string, value: unknown): void {
  if (heard("surface-refresh").id !== id) throw new Error("Another surface was refreshed.");
  feeds(id, path, value);
}

export const FLOW = `surface "flow" title="How an order ships" slot=stage {
  diagram label="From the shop to the door" """
flowchart TD
  paid([Order paid]) --> stock{In stock?}
  stock -->|yes| pack[Packed]
  stock -->|no| wait(Ordered from the maker)
  wait --> pack
  pack --> van[Picked up at 16:00]
"""
  list {
    row icon=clock title="Most orders ship the same day" subtitle="Paid before 14:00, in stock"
    row icon=alert title="The slow ones wait for the maker" subtitle="Four days on average" tone=warn
  }
}`;
const WEEK = [
  { day: "Mon", shipped: 42, late: 6 },
  { day: "Tue", shipped: 51, late: 4 },
  { day: "Wed", shipped: 38, late: 11 },
  { day: "Thu", shipped: 57, late: 2 },
  { day: "Fri", shipped: 49, late: 5 },
];
const LATE = `surface "late" title="Late orders last week" slot=stage {
  chart kind=bar from=$data.week x="day" series=["shipped", "late"] label="Orders a day"
  text "Wednesday stands out: the van came two hours late."
}`;
export const flow = () => surface(FLOW);
export const late = () => surface(LATE, { week: WEEK });

export const HEADER = `surface "header" title="The shop's header" slot=stage wait=true {
  options layout=columns mixable=true {
    option "roomy" title="Two rows" pros=["Room for every category"] {
      part "menu" { text "Coffee · Brewers · Cups · Gifts" }
      part "search" { text "A field over the whole width" }
    }
    option "compact" title="One row" pros=["More of the page shows"] {
      part "menu" { text "All categories behind one button" }
      part "search" { text "A magnifier that opens a field" }
    }
  }
  matrix criteria=["Easy to find", "Calm"] scale=5 scores=$data.scores
}`;
export const header = () => surface(HEADER, { scores: { roomy: [4, 2], compact: [3, 5] } });

export const QUESTIONS = `surface "gift-cards" title="Gift cards: three open questions" slot=stage {
  text "The plan is ready. These three are yours to decide."
  list id="open" {
    row id="expiry" icon="help-circle" title="How long is a gift card valid?" recommend="Two years, as the law asks for at least." subtitle="The old ones had one year."
    row id="part" icon="help-circle" title="Can someone pay part of an order with one?" recommend="Yes, and keep what is left on the card."
    row id="look" icon="help-circle" title="What does the email with the card say?"
  }
}`;

export const EMPTY_CART = `surface "empty-cart" title="The empty cart" slot=stage wait=true {
  frame id="cart" kit=kladler width=340 {
    vstack gap=sm pad=md {
      text id="heading" "Your cart is empty" role=title editable=true
      text id="line" "Coffee you looked at is still here." role=muted
      row id="ethiopia" title="Ethiopia, 250 g"
      row id="kenya" title="Kenya, 250 g"
      button id="shop" label="Continue shopping" variant=primary
    }
  }
}`;

const PAGES = [
  { page: "Checkout", "load ms": 1840, visits: 310 },
  { page: "Start", "load ms": 620, visits: 2140 },
  { page: "Coffee list", "load ms": 980, visits: 1690 },
  { page: "Cart", "load ms": 1210, visits: 540 },
];
const SLOW = `surface "slow" title="Why the shop feels slow" slot=stage {
  state { q="" }
  input bind=$ui.q label="Filter pages" placeholder="Part of a name"
  table from=$data.pages filter=$ui.q
  code id="cause" lang=ts file="src/checkout/load.ts" """
export async function loadCheckout(id: string) {
  const cart = await getCart(id);
  const rates = await getShipping(cart);
  const cards = await getSavedCards(cart.user);
  return { cart, rates, cards };
}
"""
}`;
export const slow = () => surface(SLOW, { pages: PAGES });

const shelf = (n: number, x: number) => `
  <g on-click='set($ui.shelf, "${n}")' label="Shelf ${n}">
    <rect x="${x}" y="20" width="130" height="100" rx="6" fill="surface-high" stroke="fg-3" stroke-width="2"/>
    <rect show='$ui.shelf == "${n}"' x="${x}" y="20" width="130" height="100" rx="6" fill="pick-surface" stroke="accent" stroke-width="3"/>
    <path d="M${x} 70h130" stroke="fg-3" stroke-width="2"/>
    <rect show='$ui.shelf == "${n}"' x="${x + 40}" y="84" width="50" height="36" rx="3" fill="series-2" stroke="fg-3" stroke-width="2"/>
    <text x="${x + 65}" y="144" text-anchor="middle" fill="fg-2">shelf ${n}</text>
  </g>`;
export const SHELVES = `surface "shelves" title="Where the coffee stands" slot=stage {
  state { shelf="11" }
  drawing label="Three shelves in the storeroom" alt="Three shelves, and a crate of coffee on the one you pick." """
<svg viewBox="0 0 520 190" font-size="14">${[11, 12, 13].map((n, i) => shelf(n, 35 + i * 160)).join("")}
  <text x="260" y="178" text-anchor="middle" font-weight="600">The coffee is on shelf {$ui.shelf}</text>
</svg>
"""
  text "Press a shelf to try the coffee there. Shelf 13 is nearest to the packing table."
}`;

const CHANGED = `surface "changed" title="What is not committed" slot=stage feeds=["git.status", "git.diffStat"] {
  grid cols=3 gap=sm {
    card title="Files" { text $data.git.diffStat.files role=title }
    card title="Added" { text $data.git.diffStat.added role=title }
    card title="Removed" { text $data.git.diffStat.removed role=title }
  }
  list {
    each in=$data.git.status.files {
      row title=$item.path badge=$item.state
    }
  }
  button "Refresh" icon="refresh-cw" on-click=refresh()
}`;
const FILES = ["src/mail/refund.ts", "src/mail/reasons.ts"];
export const status = (...more: string[]) => ({
  branch: "refund-emails",
  changed: FILES.length + more.length,
  files: [...FILES, ...more].map((path) => ({ id: path, path, state: "modified" })),
});
export const changed = () =>
  surface(CHANGED, { git: { status: status(), diffStat: { files: 2, added: 31, removed: 8 } } });

const receipt = (id: string, inside: string, rest = "") =>
  `surface "${id}" title="The receipt" slot=stage ${rest}{\n  frame id="paper" kit=kladler width=320 {\n    vstack gap=sm pad=md {${inside}\n    }\n  }\n}`;
const RECEIPT_1 = receipt(
  "receipt-1",
  `
      text id="shop" "Shop" role=title
      row id="coffee" title="Ethiopia, 250 g" badge="99.97"
      row id="total" title="Total" badge="99.97"
      text id="thanks" "Thank you and welcome back!" role=muted`,
);
const RECEIPT_2 = receipt(
  "receipt-2",
  `
      text id="shop" "Shop" role=title
      row id="coffee" title="Ethiopia, 250 g" badge="99.97"
      row id="vat" title="Of which VAT, 12%" badge="10.71"
      row id="total" title="Total, paid by card" badge="99.97"`,
  'replaces="receipt-1" ',
);
/** The receipt as Claude changed it, with how it was. */
export const revised = () =>
  surface(RECEIPT_2, {}, { rev: 2, previousSurface: surface(RECEIPT_1).item.surface, previousData: {} });

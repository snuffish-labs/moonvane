// Draws the view (boards SV-home, SV-settings, SV-command, SV-narrow and SV-narrow-session): the menu with what is
// chosen beside it, and in a narrow terminal one of the two at a time.

import type { ServerSession } from "@moonvane/core/server-control";
import { HELD_SAYS } from "../../shared/server-limits.js";
import { MARK } from "../look-after.js";
import { count, lasted, onlyHereWords, PROVIDER_LABEL, SESSION_MARK } from "../words.js";
import { type Choice, choicesOf, questionNow } from "./choices.js";
import { ready, suggestions } from "./command.js";
import {
  type Data,
  ITEMS,
  type Item,
  isHere,
  type Model,
  NARROW,
  openedOf,
  openSession,
  type Row,
  rowsOf,
  sessionsOf,
} from "./model.js";
import {
  apart,
  bold,
  type Colour,
  cut,
  filled,
  type Line,
  type Span,
  soft,
  span,
  typedLine,
  widthOf,
  wrap,
} from "./text.js";

const MENU = 34;
/** Text over more columns than this is hard to read. */
const READS = 90;
/** How many suggestions a command line has under it. */
const SUGGESTED = 5;

const STATE: Record<ServerSession["state"], Colour> = {
  "needs-you": "waiting",
  working: "working",
  done: "done",
  idle: "soft",
  ended: "error",
};
const PART = { right: "done", wrong: "error", out: "soft" } as const;

const gigabytes = (bytes: number) => bytes / 1e9;
const NOTHING: Line = [];

/** The first `most` of `lines`. The last says how many more there are, and which key shows them. */
function clipped(lines: readonly Line[], most: number): readonly Line[] {
  if (lines.length <= most) return lines;
  if (most <= 0) return [];
  const more = lines.length - most + 1;
  return [...lines.slice(0, most - 1), [soft(` … ${count(more, "more line")}. v reads it all`)]];
}

const texts = (text: string, width: number, colour?: Colour): Line[] =>
  wrap(text, Math.min(width, READS) - 2).map((line) => [span(` ${line}`, colour)]);

function sessionsShort(data: Data): Span {
  if (!data.status) return soft("");
  const sessions = sessionsOf(data);
  const of = (state: ServerSession["state"]) => sessions.filter((one) => one.state === state).length;
  const [waits, works] = [of("needs-you"), of("working")];
  if (waits > 0) return span(`${waits} need${waits === 1 ? "s" : ""} you`, "waiting");
  if (works > 0) return soft(`${works} working`);
  return soft(sessions.length > 0 ? `${sessions.length}` : "none");
}

function updateShort({ versions }: Data): Span {
  if (!versions) return soft("");
  if ("why" in versions) return soft("can't tell");
  return soft(versions.newest === versions.mine ? "the newest" : "ready");
}

/** The short word beside an item of the menu. */
const SHORT: Record<Item, (data: Data, now: number) => Span> = {
  Sessions: sessionsShort,
  Devices: ({ devices }, now) => {
    if (!devices) return soft("");
    const here = devices.phones.filter((phone) => isHere(phone, now)).length + (devices.app ? 1 : 0);
    return soft(here > 0 ? `${here} connected` : "none connected");
  },
  Accounts: ({ parts, status }) => {
    const claude = parts?.find(({ name }) => name === "Claude");
    const agy = parts?.find(({ name }) => name === "Antigravity");
    if (!claude && !agy) return soft("");
    const defaultProvider = status?.defaultProvider ?? "claude";
    const claudeIn = claude?.state === "right";
    const agyIn = agy?.state === "right";
    const defaultIn = defaultProvider === "antigravity" ? agyIn : claudeIn;
    if (!defaultIn) return span("signed out", "waiting");
    if (claudeIn && agyIn) return soft("Claude + agy");
    return soft(agyIn ? "Antigravity" : "signed in");
  },
  Repositories: ({ look }) => soft(look ? `${look.repositories.length}` : ""),
  Settings: ({ status }) => {
    if (!status) return soft("");
    const { atOnce } = status.limits;
    return soft(atOnce === null ? "no limit" : `${atOnce} at a time`);
  },
  Logs: ({ restarts, status }) => {
    if (restarts > 0) return soft(`restarted ${restarts}×`);
    return soft(status ? "nothing wrong" : "");
  },
  Check: ({ parts }) => {
    const wrong = parts?.filter(({ state }) => state === "wrong").length ?? 0;
    return wrong > 0 ? span(`${wrong} to mend`, "waiting") : soft(parts ? "all work" : "");
  },
  Update: updateShort,
  "Stop or remove": () => soft(""),
};

function menu({ data, state, now }: Model, width: number): Line[] {
  return ITEMS.map((item) => {
    const on = item === state.item;
    const name = `${on ? "›" : " "} ${item.padEnd(16)}`;
    const line = [span(" "), on ? bold(name) : span(name), SHORT[item](data, now)];
    return on ? filled(line, width, state.inside ? "bar" : "chosen") : filled(line, width);
  });
}

/** Since when a session is as it is: how long, and for what is over the time of day. */
function age({ state, since, stops, held }: ServerSession, now: number): string {
  if (held) return "waits";
  if (stops) return "stops soon";
  const minutes = Math.floor((now - since) / 60_000);
  if (minutes < 1) return "now";
  if (minutes >= 60 * 24) return lasted(now - since);
  if (state !== "needs-you" && state !== "working")
    return new Date(since).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
}

const placeOf = ({ repository, folder }: ServerSession) => repository ?? folder.split("/").at(-1) ?? folder;

function sessionRow(
  session: ServerSession,
  now: number,
  width: number,
  on: boolean,
  defaultProvider: "claude" | "antigravity",
): Line {
  const { state, name } = session;
  const prov = session.provider ?? "claude";
  const tag = prov !== defaultProvider ? [soft(`[${PROVIDER_LABEL[prov]}] `)] : [];
  const ago = soft(age(session, now).padEnd(11));
  const right = width < 60 ? [ago] : [soft(cut(placeOf(session), 28).padEnd(17)), ago];
  const line = apart([span(" "), span(SESSION_MARK[state], STATE[state]), span(` ${name} `), ...tag], right, width);
  return on ? filled(line, width, "chosen") : line;
}

/** What the session asks, with its numbered answers. */
function asks(model: Model, width: number): { head: Line[]; body: Line[]; answers: Line[] } {
  const waits = openedOf(model)?.waits;
  const none = { head: [], body: [], answers: [] };
  if (!waits) return none;
  const ask = (lead: string, text: string): Line[] =>
    texts(`${lead} ${text}`, width).map((line, i) =>
      i > 0 ? line : [span(` ${lead}`, "waiting"), span(line[0]?.text.slice(lead.length + 1) ?? "")],
    );
  const answers = choicesOf(model).map(answerLine);
  const { words } = model.state;
  if (words) {
    const asks = words.deny ? " Why: " : " Your answer: ";
    answers.push(NOTHING, [soft(asks), ...typedLine(words, width - asks.length)]);
  }
  const body = (lines: readonly string[]) => lines.flatMap((line) => texts(line, width, "soft"));
  if (waits.kind === "approval")
    return { head: ask("Asks:", `May it use ${waits.tool}?`), body: body(waits.lines), answers };
  if (waits.kind === "trust")
    return { head: ask("Asks:", "Load this folder's settings?"), body: body([waits.folder, ...waits.runs]), answers };
  const elsewhere = body(["You answer this one in MoonVane."]);
  if (waits.kind === "pick")
    return { head: ask("Asks:", waits.title), body: answers.length > 0 ? [] : elsewhere, answers };
  if (waits.kind === "chat") return { ...none, head: ask("Asks:", waits.question), answers };
  if (waits.kind === "elsewhere") return { ...none, body: elsewhere };
  const now = questionNow(model);
  return now ? { ...none, head: ask("Asks:", now.question.question), answers } : none;
}

function answerLine({ label, hint, marked }: Choice, i: number): Line {
  const mark = marked === undefined ? "" : `${marked ? "✓" : "○"} `;
  return [span(`  ${i + 1}  `), span(mark, marked ? "done" : "soft"), span(label), soft(hint ? `   ${hint}` : "")];
}

/** What Claude said last in the chosen session, and what broke its turn or ended it. */
function saidLast(model: Model, session: ServerSession, width: number): Line[] {
  const { latest = null, waits = null } = openedOf(model) ?? {};
  // A question in the chat is the last that Claude said, and stands under it already.
  const asked = waits?.kind === "chat" ? waits.question.trim() : null;
  const words = latest?.words.findLast(({ from, text }) => from === "claude" && text.trim() !== asked)?.text.trim();
  const wrong = session.why ?? latest?.failed;
  const held = session.held ? texts(`${HELD_SAYS[session.held]}.`, width, "soft") : [];
  return [...held, ...(words ? texts(words, width) : []), ...(wrong ? texts(wrong, width, "error") : [])];
}

/** The chosen session, in at most `height` lines: what it asks stands whole before what Claude said last. */
function details(model: Model, session: ServerSession, width: number, height: number): Line[] {
  const { head, body, answers } = asks(model, width);
  const said = saidLast(model, session, width);
  const asked = [...head, ...body];
  const gap = (after: readonly Line[]) => (after.length > 0 && asked.length > 0 ? [NOTHING] : []);
  const { reading } = model.state;
  if (reading !== null) {
    const all = [...said, ...gap(said), ...asked];
    return all.slice(Math.min(reading, Math.max(0, all.length - height)), reading + height);
  }
  const under = answers.length > 0 ? [NOTHING, ...answers] : [];
  const spare = height - head.length - under.length;
  // What it would do is worth more of the room than what Claude said before it, which keeps a few lines.
  const shown = clipped(body, Math.max(1, spare - Math.min(said.length + gap(said).length, 4)));
  const before = clipped(said, spare - shown.length - gap(said).length);
  return [...before, ...gap(before), ...head, ...shown, ...under];
}

const leftOf = (session: ServerSession): Span => soft(onlyHereWords(session) ?? "nothing is only here");

function sessionsPane(model: Model, width: number, height: number): Line[] {
  const { data, state, now } = model;
  if (!data.status) return [[span(` ${data.down ?? "Looking…"}`, data.down ? "error" : "soft")]];
  const sessions = sessionsOf(data);
  const open = openSession(model);
  if (!open) return [[soft(" No sessions. n starts one.")]];
  // The chosen one stays in sight, with as many of the others as leave its details room.
  const most = Math.max(3, Math.floor(height / 3));
  const at = Math.max(0, Math.min(sessions.indexOf(open) - most + 1, sessions.length - most));
  const defaultProvider = data.status.defaultProvider;
  const list = sessions
    .slice(at, at + most)
    .map((one) => sessionRow(one, now, width, state.inside && one === open, defaultProvider));
  const more = sessions.length > most ? [[soft(` ${sessions.length - most} more`)]] : [];
  const head = [NOTHING, [soft("─".repeat(width))], [bold(` ${open.name}   `), leftOf(open)], NOTHING];
  return [...list, ...more, ...head, ...details(model, open, width, height - list.length - more.length - head.length)];
}

/** Where on a row stands what it says: after the mark and the name. */
const ROW_SAYS_AT = 23;

/** Where a setting's value stands. */
const settingAt = (width: number) => (width < 60 ? 30 : 36);

function settingLine({ name, says, turns }: Row, on: boolean, width: number): Line {
  const named = span(`  ${name}`.padEnd(settingAt(width)));
  if (!turns) return filled([named, span(says)], width, on ? "chosen" : undefined);
  const [less, more] = [turns.less === null ? soft("‹") : span("‹"), turns.more === null ? soft("›") : span("›")];
  const line = [named, less, span(`  ${says.padEnd(Math.max(9, says.length + 1))}`), more];
  return filled(line, width, on ? "chosen" : undefined);
}

/** `isMarked`: others beside it have a mark, and the names stand under each other. */
function rowLine(row: Row, on: boolean, width: number, isMarked: boolean): Line {
  const { name, says, mark, turns } = row;
  if (turns !== undefined) return settingLine(row, on, width);
  const line = [
    span(" "),
    ...(mark ? [span(`${MARK[mark]} `, PART[mark])] : isMarked ? [span("  ")] : []),
    span(name.padEnd(18)),
    soft(`  ${says}`),
  ];
  return on ? filled(line, width, "chosen") : filled(line, width);
}

const LOOKING: Line[] = [[soft(" Looking…")]];
const reaches = ({ devices }: Data, width: number): Line[] => {
  if (!devices) return LOOKING;
  const { way, phones } = devices;
  return "why" in way && phones.length > 0 ? texts(`Your phones can't reach it now. ${way.why}`, width, "error") : [];
};
const untilParts = ({ parts }: Data) => (parts ? [] : LOOKING);

/** The lines over an item's rows. */
const LEAD: Record<Exclude<Item, "Sessions">, (data: Data, width: number) => Line[]> = {
  Devices: reaches,
  Accounts: untilParts,
  Check: untilParts,
  Repositories: ({ look }, width) =>
    look?.repositories.length === 0 ? texts("No repositories yet.", width, "soft") : [],
  Settings: () => [],
  Logs: ({ logs }, width) =>
    logs.length === 0
      ? texts("Reading them may ask for your password.", width, "soft")
      : [...logs.map((line) => [soft(` ${line}`)]), NOTHING],
  Update: ({ versions }, width) => {
    if (!versions) return LOOKING;
    if ("why" in versions) return texts(versions.why, width, "error");
    return versions.newest === versions.mine ? [[soft(` ${versions.mine} is the newest.`)]] : [];
  },
  "Stop or remove": ({ down }, width) => (down ? texts(down, width, "error") : []),
};

function pane(model: Model, width: number, height: number): Line[] {
  const { data, state } = model;
  if (state.item === "Sessions") return sessionsPane(model, width, height);
  const rows = rowsOf(state.item, data, model.now);
  const chosen = state.inside ? rows[state.row] : undefined;
  const says = chosen?.says ?? "";
  const saysAt = chosen?.turns === undefined ? ROW_SAYS_AT : settingAt(width);
  let chosenLine = -1;
  const isMarked = rows.some(({ mark }) => mark);
  const rowsLines: Line[] = [];
  rows.forEach((row, i) => {
    if (row.under && i > 0) rowsLines.push(NOTHING);
    if (row.under) rowsLines.push([soft(` ${row.under}`)]);
    if (state.inside && i === state.row) chosenLine = rowsLines.length;
    rowsLines.push(rowLine(row, state.inside && i === state.row, width, isMarked));
  });
  // The chosen one's words whole, where its row cuts them.
  const wrapped = widthOf(says) > width - saysAt ? [NOTHING, ...texts(says, width, "soft")] : [];
  const lines = [...rowsLines, ...wrapped];
  const over = LEAD[state.item](data, width);
  const all = [...over.slice(Math.max(0, over.length + lines.length - height)), ...lines];
  if (all.length <= height) return all;
  const lastWanted = wrapped.length > 0 ? all.length - 1 : chosenLine >= 0 ? all.length - lines.length + chosenLine : 0;
  const from = Math.max(0, Math.min(lastWanted - height + 1, all.length - height));
  return all.slice(from, from + height);
}

function bothProvidersMeter(plan: number | null, def: string, gap: string): Line {
  const claudeVal = plan === null ? "ok" : `${Math.round(plan)}%`;
  const claudeStar = def === "claude" ? [span(" ★", "accent")] : [];
  const agyVal = def === "antigravity" ? span("★", "accent") : span("ok");
  return [soft(" Claude "), span(claudeVal), ...claudeStar, soft(" · agy "), agyVal, soft(gap.slice(1))];
}

function providerMeter(
  plan: number | null,
  agyIn: boolean,
  claudeIn: boolean,
  def: string,
  narrow: boolean,
  gap: string,
): Line {
  if (agyIn && claudeIn) return bothProvidersMeter(plan, def, gap);
  if (agyIn) return [soft(" Antigravity "), span("★", "accent"), soft(gap.slice(1))];
  if (plan === null) return [];
  return [
    soft(narrow ? " Plan " : " Claude plan "),
    span(`${Math.round(plan)}%${narrow ? "" : " of 5 hours"}${gap.slice(1)}`),
  ];
}

function meters({ look, parts, status, memory, disk }: Data, narrow: boolean): Line {
  const plan = look?.limits.find(({ window }) => window === "five_hour")?.utilization ?? null;
  const agyIn = parts?.find(({ name }) => name === "Antigravity")?.state === "right";
  const claudeIn = parts?.find(({ name }) => name === "Claude")?.state === "right";
  const def = status?.defaultProvider ?? "claude";
  const used = gigabytes(memory.used).toFixed(1);
  const free = Math.floor(gigabytes(disk));
  const gap = narrow ? "  " : "    ";
  return [
    ...providerMeter(plan, agyIn, claudeIn, def, narrow, gap),
    ...[soft(" Memory "), span(narrow ? `${used} GB` : `${used} of ${Math.round(gigabytes(memory.total))} GB`)],
    ...[soft(`${gap}Disk `), span(`${free} GB${narrow ? "" : " free"}`)],
  ];
}

/** How the server is, at the end of the bar. */
function running({ status, down }: Data, now: number, narrow: boolean): Line {
  if (!status) return down ? [span("✕ ", "error"), span("doesn't run ")] : [];
  if (status.paused) return [span("‖ ", "waiting"), span("paused ")];
  return [span("✓ ", "done"), span(narrow ? "running " : `running for ${lasted(now - status.since)} `)];
}

function top({ data, columns, now, state }: Model, narrow: boolean): Line {
  const open = state.item === "Sessions" ? openSession({ data, state }) : null;
  const right = running(data, now, narrow);
  if (!narrow) return apart([bold(` MoonVane on ${data.server}`)], right, columns, "bar");
  if (!state.inside) return apart([bold(` ${data.server}`)], right, columns, "bar");
  if (!open) return apart([bold(` ‹ ${state.item}`)], right, columns, "bar");
  return apart([bold(` ‹ ${open.name}`)], [span(`${SESSION_MARK[open.state]} `, STATE[open.state])], columns, "bar");
}

const key = (name: string, does: string): Span[] => [bold(` ${name}`), soft(` ${does}  `)];

/** The digits that answer. */
function digits(n: number): Span[] {
  if (n === 0) return [];
  return key(n > 4 ? `1-${n}` : Array.from({ length: n }, (_, i) => i + 1).join(" "), "answer");
}

const LAST = [...key(":", "command"), ...key("q", "leave")];

function menuKeys({ state, data, now }: Model, narrow: boolean, answers: Span[]): Line {
  const has = state.item === "Sessions" ? sessionsOf(data).length > 0 : rowsOf(state.item, data, now).length > 0;
  if (narrow) return [...key("jk", "choose"), ...(has ? key("↵", "open") : []), ...LAST];
  const pause = data.status ? key("p", data.status.paused ? "go on" : "pause all") : [];
  return [...key("j k", "choose"), ...(has ? key("↵", "go in") : []), ...answers, ...pause, ...LAST];
}

/** The keys that do something now. */
function keys(model: Model, narrow: boolean): Line {
  const { inside, item, words, reading, row } = model.state;
  if (words) return [...key("↵", "answer"), ...key("esc", "back")];
  if (reading !== null) return [...key("j k", "scroll"), ...key("esc", "back")];
  const ofSessions = item === "Sessions";
  const answers = ofSessions ? digits(choicesOf(model).length) : [];
  if (!inside) return menuKeys(model, narrow, answers);
  const { word, first = "do it", turns, forget } = rowsOf(item, model.data, model.now)[row] ?? {};
  const does = turns?.less || turns?.more ? key("h l", "change") : word ? key("↵", first) : [];
  const forgets = forget ? key("f", "forget trust") : [];
  if (narrow) return [...answers, ...does, ...forgets, ...key("esc", "back"), ...key(":", "command")];
  const stop = ofSessions ? key("s", "stop") : [];
  return [
    ...key("j k", "choose"),
    ...answers,
    ...stop,
    ...does,
    ...forgets,
    ...key("esc", "back to the menu"),
    ...LAST,
  ];
}

/** The lines that a command line takes from the bottom of what stands over it. */
function commandLines({ state, columns }: Model): Line[] {
  const { command } = state;
  if (!command) return [];
  const text = command.before + command.after;
  const all = suggestions(text);
  const picked = all[command.pick]?.[0];
  const same = ready(text, picked) ? text : picked;
  const at = Math.max(0, command.pick - SUGGESTED + 1);
  const rows = all.slice(at, at + SUGGESTED);
  return [
    [soft("─".repeat(columns))],
    ...rows.map(([typed, does], i) => {
      const on = at + i === command.pick;
      const line = [span(` ${on ? "›" : " "} `), on ? bold(typed.padEnd(34)) : span(typed.padEnd(34)), soft(does)];
      return on ? filled(line, columns, "chosen") : line;
    }),
    NOTHING,
    filled([span(" :", "accent"), ...typedLine(command, columns - 2)], columns, "bar"),
    [soft(` The same words work in the shell: moonvane --remote-control ${same}`)],
  ];
}

function wide(model: Model, height: number): Line[] {
  const right = model.columns - MENU - 3;
  const [items, beside] = [menu(model, MENU), pane(model, right, height)];
  return Array.from({ length: height }, (_, i) => [
    ...filled(items[i] ?? NOTHING, MENU),
    soft(" │ "),
    ...(beside[i] ?? NOTHING),
  ]);
}

function narrowMenu(model: Model, height: number): Line[] {
  const { data, columns, now } = model;
  const most = Math.max(1, height - ITEMS.length - 3);
  const sessions = sessionsOf(data).slice(0, most);
  const def = data.status?.defaultProvider ?? "claude";
  return [
    ...sessions.map((one) => sessionRow(one, now, columns, false, def)),
    ...(sessions.length > 0 ? [NOTHING] : []),
    ...[[soft("─".repeat(columns))], ...menu(model, columns)],
  ];
}

function narrowSession(model: Model, open: ServerSession, height: number): Line[] {
  const { columns } = model;
  const head = [[span(` ${placeOf(open)}`)], [span(" "), leftOf(open)], NOTHING, [soft("─".repeat(columns))], NOTHING];
  return [...head, ...details(model, open, columns, height - head.length)];
}

/** What came of the last thing you did, and the keys. */
function foot(model: Model, narrow: boolean): Line[] {
  const { state, columns } = model;
  const { note } = state;
  const said = note ? wrap(note.text, columns - 2).slice(0, 3) : [""];
  const notes = said.map((line) => [span(` ${line}`, note?.failed ? "error" : "soft")]);
  return [...notes, filled(keys(model, narrow), columns, "bar")];
}

/** The whole screen: exactly its rows, each of them exactly its columns wide. */
export function screen(model: Model): Line[] {
  const { data, state, columns, rows } = model;
  const narrow = columns < NARROW;
  const under = state.command ? commandLines(model) : foot(model, narrow);
  const opened = narrow && state.inside;
  const over = [top(model, narrow), NOTHING, ...(opened ? [] : [meters(data, narrow), NOTHING])];
  const height = Math.max(0, rows - over.length - under.length);
  const open = openSession(model);
  const middle = () => {
    if (!narrow) return wide(model, height);
    if (!opened) return narrowMenu(model, height);
    return state.item === "Sessions" && open ? narrowSession(model, open, height) : pane(model, columns, height);
  };
  const body = middle();
  const all = [...over, ...Array.from({ length: height }, (_, i) => body[i] ?? NOTHING), ...under];
  // Where the terminal is too low for all, the end stays: what you type, and the keys.
  return all.slice(-rows).map((line) => filled(line, columns));
}

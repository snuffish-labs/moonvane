// What the full-screen view of `moonvane --remote-control` shows, and what a person has chosen and typed in it.

import type { ProviderId } from "@moonvane/core/protocol";
import type {
  ServerAlerts,
  ServerLimits,
  ServerLook,
  ServerPhones,
  ServerSession,
  ServerStatus,
  ServerVersion,
} from "@moonvane/core/server-control";
import { LIMIT_CHOICES } from "../../shared/server-limits.js";
import { SERVICE_HOME } from "../install.js";
import type { Part } from "../look-after.js";
import { placesIn } from "../repositories.js";
import { count, lasted, numberOf, type ServerPhone } from "../words.js";
import type { Typed } from "./text.js";

export const ITEMS = [
  "Sessions",
  "Devices",
  "Accounts",
  "Repositories",
  "Settings",
  "Logs",
  "Check",
  "Update",
  "Stop or remove",
] as const;
export type Item = (typeof ITEMS)[number];

/** What is known of the server. Null where it isn't yet. */
export type Data = {
  server: string;
  status: ServerStatus | null;
  look: Pick<ServerLook, "limits" | "repositories"> | null;
  /** The session that was looked at last, which may no longer be the chosen one. */
  open: ({ id: string } & Pick<ServerLook, "latest" | "waits">) | null;
  /** Why the host doesn't answer. */
  down: string | null;
  parts: Part[] | null;
  devices: ServerPhones | null;
  versions: ServerVersion | null;
  /** The newest lines of the service's log. Empty where only root may read them. */
  logs: string[];
  /** How often systemd had to start the service again. */
  restarts: number;
  memory: { used: number; total: number };
  /** Bytes. */
  disk: number;
};

export type State = {
  item: Item;
  /** The keys are the open item's, and no longer the menu's. */
  inside: boolean;
  /** The chosen session's id, so that it stays chosen when others come and go. */
  session: string | null;
  /** The chosen row of an item that isn't Sessions. */
  row: number;
  /** The command line, with the chosen suggestion. */
  command: (Typed & { pick: number }) | null;
  /** The answer in your own words to what `session` asked: to a question, or why you deny. */
  words: (Typed & { deny: boolean; session: string; asked: string }) | null;
  /** The answers so far to the card `asked`, which can have several questions, and what is marked for the next. */
  given: { asked: string; answers: Record<string, string>; marked: readonly string[] } | null;
  /** The chosen session read whole, from this line on. */
  reading: number | null;
  /** What came of the last thing you did. */
  note: { text: string; failed: boolean } | null;
};

export const START: State = {
  item: "Sessions",
  ...{ inside: false, session: null, row: 0 },
  ...{ command: null, words: null, given: null, reading: null, note: null },
};

export type Model = { data: Data; state: State; columns: number; rows: number; now: number };

/** Under this many columns the menu is the whole screen, and an item opens over it. */
export const NARROW = 80;

/** What waits for you stands first, then what works. */
const ORDER = ["needs-you", "working", "done", "idle", "ended"];

export const sessionsOf = ({ status }: Data): ServerSession[] =>
  [...(status?.sessions ?? [])].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));

export function openSession({ data, state }: Pick<Model, "data" | "state">): ServerSession | null {
  const sessions = sessionsOf(data);
  return sessions.find(({ id }) => id === state.session) ?? sessions[0] ?? null;
}

/** What was heard of the chosen session, once it was. */
export const openedOf = (model: Pick<Model, "data" | "state">): Data["open"] =>
  model.data.open?.id === openSession(model)?.id ? model.data.open : null;

/**
 * The state once `data` is newer. It keeps a session chosen while others come and go. From the menu, one that waits for
 * you comes first.
 */
export function settled({ data, state }: Pick<Model, "data" | "state">): State {
  const { words } = state;
  const sessions = sessionsOf(data);
  const chosen = sessions.find(({ id }) => id === state.session);
  if (words && (!chosen || (data.open?.id === words.session && data.open.waits?.id !== words.asked))) {
    const text = `It no longer waits for that, so this wasn't sent: ${words.before}${words.after}`;
    return settled({ data, state: { ...state, words: null, note: { text, failed: true } } });
  }
  const waits = sessions.find((one) => one.state === "needs-you");
  if (chosen && (state.inside || words || chosen.state === "needs-you" || !waits)) return state;
  return { ...state, reading: null, session: (waits ?? sessions[0])?.id ?? null };
}

/**
 * An item's rows that can be chosen, each with what ↵ does there: a word to run, or one to go on writing. `first`: what
 * it does, when the word only stands on the command line then, for one more ↵. `turns`: the words for less and for more
 * of what it says, in place of one for ↵; null for a setting that is only told. `under`: the heading it begins.
 */
export type Row = {
  name: string;
  says: string;
  mark?: Part["state"];
  word?: string;
  first?: string;
  turns?: Turns | null;
  under?: string;
  /** What `f` writes on the command line: a word that takes the trust in it back. */
  forget?: string;
};
export type Turns = { less: string | null; more: string | null };

/** A phone that has the page open says so at least each minute. */
const HERE_MS = 2 * 60_000;
export const isHere = ({ seenAt }: ServerPhone, now: number) => now - seenAt < HERE_MS;

function devicesOf({ app, phones }: ServerPhones, now: number): Row[] {
  const computer = app ? "Connected from your computer" : "Not connected from a computer now";
  return [
    { name: "MoonVane", says: computer, mark: app ? "right" : "out" },
    ...phones.map((phone): Row => {
      const here = isHere(phone, now);
      const seen = here ? "Connected" : `Here ${lasted(now - phone.seenAt)} ago`;
      const says = `${seen}, paired ${lasted(now - phone.pairedAt)} ago`;
      return {
        name: phone.name,
        says,
        mark: here ? "right" : "out",
        word: `unpair ${numberOf(phone)}`,
        first: "take it off",
      };
    }),
    { name: "Pair an iPhone", says: "With a code to scan, over Tailscale", word: "pair" },
  ];
}

/** The choices on either side of `to`, which needn't be one itself. Null stands for no limit, the most there is. */
function beside(to: number | null, choices: readonly (number | null)[], word: (to: number | null) => string): Turns {
  const size = (n: number | null) => n ?? Number.POSITIVE_INFINITY;
  const less = choices.findLast((one) => size(one) < size(to));
  const more = choices.find((one) => size(one) > size(to));
  return { less: less === undefined ? null : word(less), more: more === undefined ? null : word(more) };
}

const limitRows = ({ atOnce, hours, plan }: ServerLimits): Row[] => [
  {
    under: "Limits",
    ...{ name: "Sessions at the same time", says: atOnce === null ? "no limit" : `${atOnce}` },
    turns: beside(atOnce, LIMIT_CHOICES.atOnce, (to) => `limits at-once ${to ?? "none"}`),
  },
  {
    ...{ name: "Go on without you for", says: hours === null ? "always" : count(hours, "hour") },
    turns: beside(hours, LIMIT_CHOICES.hours, (to) => `limits hours ${to ?? "always"}`),
  },
  {
    ...{ name: "Start nothing new at", says: `${plan}%` },
    turns: beside(plan, LIMIT_CHOICES.plan, (to) => `limits plan ${to}`),
  },
];

const onOff = (on: boolean, name: string): Turns =>
  on ? { less: `alerts ${name} off`, more: null } : { less: null, more: `alerts ${name} on` };

const alertRows = ({ sessions, server }: ServerAlerts): Row[] => [
  {
    under: "Alerts on your phone",
    name: "A session needs you",
    says: sessions ? "on" : "off",
    turns: onOff(sessions, "sessions"),
  },
  { name: "The server needs you", says: server ? "on" : "off", turns: onOff(server, "server") },
];

const settingRows = ({ limits, alerts }: ServerStatus): Row[] => [
  ...limitRows(limits),
  ...alertRows(alerts),
  // Claude Code comes with MoonVane, and root alone can put another in place, so neither updates by itself.
  { under: "Updates", name: "MoonVane and Claude Code", says: "ask me", turns: { less: null, more: null } },
  { under: "Folders", name: "Repositories", says: placesIn(SERVICE_HOME, SERVICE_HOME).folder, turns: null },
];

const repositoryRows = (names: readonly string[], trusted: readonly string[]): Row[] => [
  ...names.map((name): Row => {
    const row = { name, says: "", word: `start ${name} <task>`, first: "start a session" };
    return trusted.includes(name)
      ? { ...row, says: "Its settings load without asking", forget: `forget ${name}` }
      : row;
  }),
  { name: "Clone one", says: "From GitHub, Azure DevOps or elsewhere", word: "clone <address>" },
];

const PROVIDER_NAMES: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity" };
const AI_PART_NAMES = new Set<string>(Object.values(PROVIDER_NAMES));

function accountRows(parts: readonly Part[], status: ServerStatus | null): Row[] {
  const ofPart = ({ name, says, state, word }: Part): Row => ({ name, says, mark: state, ...(word && { word }) });
  const notAccounts = ["This server", "MoonVane", "Limits", "Your iPhone"];
  const rows = parts.filter(({ name }) => !notAccounts.includes(name)).map(ofPart);
  const ai = rows.filter(({ name }) => AI_PART_NAMES.has(name));
  const hosts = rows.filter(({ name }) => !AI_PART_NAMES.has(name));
  if (hosts[0]) hosts[0] = { ...hosts[0], under: "Code hosts" };
  if (!status) {
    if (ai[0]) ai[0] = { ...ai[0], under: "AI providers" };
    return [...ai, ...hosts];
  }
  const current = status.defaultProvider ?? "claude";
  const pick: Row = {
    under: "AI providers",
    name: "Default provider",
    says: PROVIDER_NAMES[current],
    turns:
      current === "claude" ? { less: null, more: "provider antigravity" } : { less: "provider claude", more: null },
  };
  return [pick, ...ai, ...hosts];
}

export function rowsOf(item: Item, { status, look, parts, versions, devices }: Data, now: number): Row[] {
  const ofPart = ({ name, says, state, word }: Part): Row => ({ name, says, mark: state, ...(word && { word }) });
  if (item === "Devices") return devices ? devicesOf(devices, now) : [];
  if (item === "Accounts") return parts ? accountRows(parts, status) : [];
  if (item === "Check") return (parts ?? []).map(ofPart);
  if (item === "Repositories") return repositoryRows(look?.repositories ?? [], status?.trusted ?? []);
  if (item === "Update" && versions && "newest" in versions && versions.newest !== versions.mine)
    return [{ name: `Get ${versions.newest}`, says: `This server has ${versions.mine}`, word: "update" }];
  if (item === "Logs") return [{ name: "Read the last 200 lines", says: "", word: "logs" }];
  return ofServer(item, status);
}

/** The rows of what is set on the server as a whole. */
function ofServer(item: Item, status: ServerStatus | null): Row[] {
  if (item === "Stop or remove") return stopRows(status);
  return item === "Settings" && status ? settingRows(status) : [];
}

function stopRows(status: ServerStatus | null): Row[] {
  const pause = status?.paused
    ? { name: "Go on", says: "The sessions that worked go on", word: "resume" }
    : { name: "Pause all", says: "Sessions stop where they work", word: "pause" };
  return [
    ...(status ? [pause] : []),
    { name: "Remove MoonVane", says: "It says first what is only here", word: "remove" },
  ];
}

// The setup of a server as a list of steps (board SV-setup, Direction D): which one is next, what it asks, and how that looks.

import type { ProviderId } from "@moonvane/core/protocol";
import { MARK, type Part } from "../look-after.js";
import { NARROW } from "./model.js";
import { bold, filled, type Line, soft, span, type Typed, typedLine, wrap } from "./text.js";

/** An answer to a step: a word of the shell to run, a provider choice, a line to write, or neither. */
export type Answer = { label: string; hint?: string } & (
  | { does: "run"; words: string[] }
  | { does: "providers"; providers: readonly ProviderId[]; defaultProvider: ProviderId }
  | { does: "write" | "skip" | "look" }
);

/** Who the git of the person who sets it up says makes a commit. */
export type Own = { name: string; email: string } | null;

/** `suggests`: which answer is chosen at first, else the first. */
type Step = {
  name: string;
  later: string;
  asks: string;
  answers: (setup: Setup) => Answer[];
  suggests?: (memory: number) => number;
};

const LOOK: Answer = { label: "Look again", does: "look" };
const SKIP: Answer = { label: "Skip", hint: "you can add it later", does: "skip" };
const signIn = (which: string, hint?: string): Answer => ({
  label: "Sign in",
  ...(hint && { hint }),
  does: "run",
  words: ["sign-in", which],
});
const OWN_HINT = "as your own git says";
const ELSE: Answer = { label: "Somebody else", does: "write" };
const FORM = "Name <email>";

const AT_ONCE = [1, 3, 5];
/** Which of `AT_ONCE` suits so many gigabytes: a session takes one or two, and its tests more. */
const suits = (memory: number) => (memory < 6 ? 0 : memory < 12 ? 1 : 2);

const partNamed = (parts: readonly Part[] | null, name: string) => parts?.find((part) => part.name === name);
const hasSignedInProvider = (parts: readonly Part[] | null) =>
  partNamed(parts, "Claude")?.state === "right" || partNamed(parts, "Antigravity")?.state === "right";

function providerAnswers(parts: readonly Part[] | null): Answer[] {
  const agy = partNamed(parts, "Antigravity");
  const agyMissing = agy && !agy.word && agy.state !== "right";
  const agyHint = agyMissing ? "install agy on this server first" : "uses agy on this server (agy login --no-browser)";
  return [
    {
      label: "Claude Code",
      hint: "bundled with MoonVane",
      does: "providers",
      providers: ["claude"],
      defaultProvider: "claude",
    },
    {
      label: "Antigravity",
      hint: agyHint,
      does: "providers",
      providers: ["antigravity"],
      defaultProvider: "antigravity",
    },
    {
      label: "Both (Antigravity default)",
      hint: "sign in to both; change in Settings",
      does: "providers",
      providers: ["claude", "antigravity"],
      defaultProvider: "antigravity",
    },
    {
      label: "Both (Claude default)",
      hint: "sign in to both; change in Settings",
      does: "providers",
      providers: ["claude", "antigravity"],
      defaultProvider: "claude",
    },
  ];
}

const STEPS: Step[] = [
  { name: "This server", later: "", asks: "", answers: () => [LOOK] },
  {
    ...{ name: "MoonVane", later: "Starts with the server and goes on when you log out" },
    asks: "Put MoonVane on this server?",
    answers: () => [{ label: "Set it up", hint: "may ask for your password", does: "run", words: ["setup"] }],
  },
  {
    ...{ name: "Providers", later: "Which coding agent this server runs" },
    asks: "Which coding agent should this server run?",
    answers: ({ parts }) => providerAnswers(parts),
  },
  {
    ...{ name: "Claude", later: "The plan that Claude sessions use" },
    ...{ asks: "Sign in to Claude with your plan?", answers: () => [signIn("claude")] },
  },
  {
    ...{ name: "Antigravity", later: "Uses agy on this server" },
    ...{
      asks: "Sign in to Antigravity?",
      answers: () => [signIn("antigravity", "prints a sign-in link (agy login --no-browser)")],
    },
  },
  {
    ...{ name: "GitHub", later: "For repositories there" },
    ...{ asks: "Are your repositories on GitHub?", answers: () => [signIn("github"), SKIP] },
  },
  {
    ...{ name: "Azure DevOps", later: "For repositories there" },
    ...{ asks: "Are your repositories on Azure DevOps?", answers: () => [signIn("azure"), SKIP] },
  },
  {
    ...{ name: "Commits", later: "Who the sessions' commits are made by" },
    asks: "Who are the sessions' commits made by?",
    answers: ({ own }) => {
      if (!own) return [{ ...ELSE, label: "Write a name and an email" }];
      const { name, email } = own;
      return [{ label: `${name} <${email}>`, hint: OWN_HINT, does: "run", words: ["commits-as", name, email] }, ELSE];
    },
  },
  {
    ...{ name: "Limits", later: "How many work at the same time" },
    asks: "How many sessions may work at the same time?",
    answers: ({ memory }) => [
      ...AT_ONCE.map(
        (n, i): Answer => ({
          ...{ label: `${n}`, does: "run", words: ["limits", "at-once", `${n}`] },
          ...(i === suits(memory) && { hint: `suggested for this server's ${memory} GB of memory` }),
        }),
      ),
      { label: "No limit", does: "run", words: ["limits", "at-once", "none"] },
    ],
    suggests: suits,
  },
  {
    ...{ name: "Your iPhone", later: "A code to scan, over Tailscale", asks: "Reach the server from your iPhone?" },
    answers: () => [{ label: "Show a code", hint: "to scan with its camera", does: "run", words: ["pair"] }, SKIP],
  },
];

export type Setup = {
  /** Something is to do. Until that is known it doesn't say that it sets anything up. */
  started: boolean;
  /** Null until they are known. */
  parts: Part[] | null;
  own: Own;
  /** The server's, in gigabytes. */
  memory: number;
  /** The providers picked in the Providers step; undefined until chosen (or skipped when one is already signed in). */
  providers?: readonly ProviderId[] | undefined;
  /** The names of the steps that are left out. */
  skipped: readonly string[];
  /** The chosen answer to the step that is next; null until you choose. */
  pick: number | null;
  /** The name and email that are being written. */
  words: Typed | null;
  note: string | null;
};

/** The visible steps for the current setup state (branching on `Providers`). */
function activeSteps(setup: Setup): Step[] {
  const signedIn = hasSignedInProvider(setup.parts);
  const picked = setup.providers;
  return STEPS.filter(({ name }) => {
    if (name === "Providers") return !signedIn && picked === undefined;
    if (name === "Claude") {
      if (picked !== undefined) return picked.includes("claude");
      return signedIn && partNamed(setup.parts, "Claude")?.state === "right";
    }
    if (name === "Antigravity") {
      if (picked !== undefined) return picked.includes("antigravity");
      return signedIn && partNamed(setup.parts, "Antigravity")?.state === "right";
    }
    return true;
  });
}

const partOf = ({ parts }: Setup, { name }: Step) => parts?.find((part) => part.name === name);

/** Whether sessions can work with these. At least one coding agent (or an unreadable check) and Commits must be right. */
export const canWork = (parts: readonly Part[]): boolean => {
  if (!parts.some(({ name, state }) => name === "MoonVane" && state === "right")) return false;
  const providers = parts.filter(({ name }) => name === "Claude" || name === "Antigravity");
  const hasProvider =
    providers.length === 0 ||
    providers.some(({ state }) => state === "right") ||
    providers.some(({ state, word }) => state === "wrong" && !word);
  if (!hasProvider) return false;
  return !parts.some(
    ({ name, state, word }) => name !== "Claude" && name !== "Antigravity" && state === "wrong" && word,
  );
};

/** The first step that isn't done or left out, with what it asks. Null when none is left. */
export function nextStep(setup: Setup): { name: string; asks: string; answers: Answer[]; pick: number } | null {
  const step = activeSteps(setup).find(
    (one) => (one.name === "Providers" || partOf(setup, one)?.state !== "right") && !setup.skipped.includes(one.name),
  );
  if (!step) return null;
  const { name, asks, answers, suggests } = step;
  const { memory, pick } = setup;
  if (name === "Providers") return { name, asks, answers: answers(setup), pick: pick ?? 0 };
  const part = partOf(setup, step);
  // MoonVane's word is `setup`, also where it is there and doesn't run.
  if (!part || part.word || name === "MoonVane")
    return { name, asks, answers: answers(setup), pick: pick ?? suggests?.(memory) ?? 0 };
  // Nothing here mends it, such as a tool that isn't there.
  const canSkip =
    part.state === "out" || ((name === "Claude" || name === "Antigravity") && hasSignedInProvider(setup.parts));
  return { name, asks: part.says, answers: canSkip ? [LOOK, SKIP] : [LOOK], pick: pick ?? 0 };
}

/** The words for a name and email as one writes them, `Name <email>`. Null for anything else. */
export function commitsWords(text: string): string[] | null {
  const [, name, email] = /^\s*([^<>]*[^<>\s])\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(text) ?? [];
  return name && email ? ["commits-as", name.trim(), email] : null;
}

function answersOf(
  { words }: Setup,
  { answers, pick }: { answers: readonly Answer[]; pick: number },
  at: number,
  columns: number,
): Line[] {
  const before = span(" ".repeat(at - 2));
  const lines = answers.map(({ label, hint }, i): Line => {
    const on = i === pick;
    const says = [on ? bold(`› ${label}`) : span(`  ${label}`), soft(hint ? `   ${hint}` : "")];
    return on ? [before, ...filled(says, Math.min(columns - at, 66), "chosen")] : [before, ...says];
  });
  if (!words) return lines;
  const asks = `  ${FORM}: `;
  const typed: Line = [before, soft(asks), ...typedLine(words, columns - at + 2 - asks.length)];
  return [...lines, [], typed];
}

function stepLines(setup: Setup, columns: number): Line[] {
  const at = columns < NARROW ? 4 : 22;
  const next = nextStep(setup);
  return activeSteps(setup).flatMap((step): Line[] => {
    const { name, later } = step;
    const part = partOf(setup, step);
    const row = (mark: Line[number], says: string): Line => [
      span("  "),
      mark,
      span(` ${name.padEnd(17)} `),
      soft(says),
    ];
    if (name === next?.name && setup.parts) {
      const [first = "", ...more] = wrap(next.asks, Math.max(10, columns - at - 2)).map((line) => bold(line));
      const head: Line = [span("  "), span("›", "accent"), bold(` ${name.padEnd(17)} `)];
      const asks =
        at === 22
          ? [[...head, first || bold("")], ...more.map((line): Line => [span(" ".repeat(at)), line])]
          : [head, ...[first || bold(""), ...more].map((line): Line => [span(" ".repeat(at)), line])];
      return [...asks, [], ...answersOf(setup, next, at, columns), []];
    }
    if (part?.state === "right") return [row(span(MARK.right, "done"), part.says)];
    if (setup.skipped.includes(name)) return [row(soft(MARK.out), "Skipped, you can add it later")];
    return [row(soft("○"), later)];
  });
}

export function setupScreen(setup: Setup, columns: number, rows: number): Line[] {
  const { started, parts, words, note } = setup;
  const key = (name: string, does: string): Line => [bold(`  ${name}`), soft(` ${does} `)];
  const keys = words
    ? [...key("↵", "go on"), ...key("esc", "back")]
    : [...key("↑↓", "choose"), ...key("↵", "go on"), ...key("esc", "stop here")];
  const looking: Line = [soft("  Looking at this server…")];
  const lines: Line[] = started
    ? [
        [],
        [bold("  Set up MoonVane on this server")],
        [soft("  You can stop at any step. The same command goes on where you left.")],
        [],
        ...stepLines(setup, columns),
        [],
        ...(note ? [...wrap(note, columns - 4).map((line): Line => [span(`  ${line}`, "error")]), []] : []),
        parts ? keys : looking,
      ]
    : [[], looking];
  // Where the terminal is too low for all, the end stays: the question, and the keys.
  const shown = lines.slice(-rows);
  return Array.from({ length: rows }, (_, i) => filled(shown[i] ?? [], columns));
}

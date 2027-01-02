// The setup of a server as a list of steps (board SV-setup): which one is next, what it asks, and how that looks.

import type { ProviderId } from "@moonvane/core/protocol";
import { MARK, type Part } from "../look-after.js";
import { NARROW } from "./model.js";
import { bold, filled, type Line, soft, span, type Typed, typedLine, wrap } from "./text.js";

const PROVIDER_NAMES: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity" };

/** An answer to a step: a word of the shell to run, a line to write, or neither. */
type Answer = { label: string; hint?: string } & (
  | { does: "run"; words: string[] }
  | { does: "write" | "skip" | "look" }
);

/** Who the git of the person who sets it up says makes a commit. */
export type Own = { name: string; email: string } | null;

/** `suggests`: which answer is chosen at first, else the first. */
type Step = {
  name: string;
  /** The `Part.name` that satisfies this step; defaults to `name`. */
  partName?: string;
  later: string;
  asks: string;
  answers: (own: Own, memory: number, defaultProvider: ProviderId) => Answer[];
  suggests?: (memory: number) => number;
  /** True when the step can be satisfied without a matching `Part` (such as choosing the default provider). */
  doneWhen?: (setup: Setup) => string | null;
  /** When the matching part has no `word` to mend it (e.g. missing CLI), optional fallback answers. */
  fallback?: (part: Part, defaultProvider: ProviderId) => Answer[];
};

const LOOK: Answer = { label: "Look again", does: "look" };
const SKIP: Answer = { label: "Skip", hint: "you can add it later", does: "skip" };
const signIn = (which: string): Answer => ({ label: "Sign in", does: "run", words: ["sign-in", which] });
const OWN_HINT = "as your own git says";
const ELSE: Answer = { label: "Somebody else", does: "write" };
const FORM = "Name <email>";

const AT_ONCE = [1, 3, 5];
/** Which of `AT_ONCE` suits so many gigabytes: a session takes one or two, and its tests more. */
const suits = (memory: number) => (memory < 6 ? 0 : memory < 12 ? 1 : 2);

const anyProviderRight = (parts: readonly Part[] | null): boolean =>
  parts?.some(({ name, state }) => (name === "Claude" || name === "Antigravity") && state === "right") ?? false;

const otherProvider = (provider: ProviderId): ProviderId => (provider === "claude" ? "antigravity" : "claude");

const providerSignInStep = (provider: ProviderId, optional: boolean): Step => {
  const name = PROVIDER_NAMES[provider];
  const asks = optional
    ? `Also set up ${name} on this server?`
    : provider === "claude"
      ? "Sign in to Claude with your plan?"
      : "Sign in to Antigravity (agy)?";
  return {
    name,
    later: optional ? "Optional, add a second one now or later" : "Sign in to the provider you pick",
    asks,
    answers: () => (optional ? [signIn(provider), SKIP] : [signIn(provider)]),
    fallback: (part) => {
      if (optional || part.state === "out") return [LOOK, SKIP];
      if (provider === "antigravity")
        return [LOOK, { label: "Use Claude instead", does: "run", words: ["provider", "claude"] }];
      return [LOOK];
    },
  };
};

/** In the order they go: the accounts are those of a user that the second one makes. */
function stepsFor(setup: Setup): Step[] {
  const primary: ProviderId = setup.defaultProvider ?? "claude";
  const secondary = otherProvider(primary);
  const chosen = setup.providerChosen === true || anyProviderRight(setup.parts);
  return [
    { name: "This server", later: "", asks: "", answers: () => [LOOK] },
    {
      ...{ name: "MoonVane", later: "Starts with the server and goes on when you log out" },
      asks: "Put MoonVane on this server?",
      answers: () => [{ label: "Set it up", hint: "may ask for your password", does: "run", words: ["setup"] }],
    },
    {
      name: "AI provider",
      later: "Which AI provider new sessions start with",
      asks: "Which AI provider should sessions start with?",
      doneWhen: () => (chosen ? PROVIDER_NAMES[primary] : null),
      answers: () => [
        { label: "Claude", hint: "bundled with MoonVane", does: "run", words: ["provider", "claude"] },
        { label: "Antigravity", hint: "uses or installs the agy CLI", does: "run", words: ["provider", "antigravity"] },
      ],
    },
    chosen
      ? providerSignInStep(primary, false)
      : {
          name: "Sign in",
          partName: PROVIDER_NAMES[primary],
          later: "Sign in to the provider you pick",
          asks: "",
          answers: () => [signIn(primary)],
        },
    chosen
      ? providerSignInStep(secondary, true)
      : {
          name: "Another provider",
          partName: PROVIDER_NAMES[secondary],
          later: "Optional, add a second one now or later",
          asks: "",
          answers: () => [signIn(secondary), SKIP],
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
      answers: (own) => {
        if (!own) return [{ ...ELSE, label: "Write a name and an email" }];
        const { name, email } = own;
        return [{ label: `${name} <${email}>`, hint: OWN_HINT, does: "run", words: ["commits-as", name, email] }, ELSE];
      },
    },
    {
      ...{ name: "Limits", later: "How many work at the same time" },
      asks: "How many sessions may work at the same time?",
      answers: (_, memory) => [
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
}

export type Setup = {
  /** Something is to do. Until that is known it doesn't say that it sets anything up. */
  started: boolean;
  /** Null until they are known. */
  parts: Part[] | null;
  own: Own;
  /** The server's, in gigabytes. */
  memory: number;
  /** Which AI provider new sessions start with on this server; defaults to claude. */
  defaultProvider?: ProviderId;
  /** Whether the user already chose the default provider on this server. */
  providerChosen?: boolean;
  /** The names of the steps that are left out. */
  skipped: readonly string[];
  /** The chosen answer to the step that is next; null until you choose. */
  pick: number | null;
  /** The name and email that are being written. */
  words: Typed | null;
  note: string | null;
};

const partOf = ({ parts }: Setup, step: Step) => parts?.find((part) => part.name === (step.partName ?? step.name));

/** Whether sessions can work with these. A sign-in that can't be told isn't one to ask for. */
export const canWork = (parts: readonly Part[]): boolean =>
  parts.some(({ name, state }) => name === "MoonVane" && state === "right") &&
  !parts.some(({ state, word }) => state === "wrong" && word);

/** The first step that isn't done or left out, with what it asks. Null when none is left. */
export function nextStep(setup: Setup): { name: string; asks: string; answers: Answer[]; pick: number } | null {
  const steps = stepsFor(setup);
  const step = steps.find((one) => {
    if (setup.skipped.includes(one.name)) return false;
    if (one.doneWhen) return one.doneWhen(setup) === null;
    return partOf(setup, one)?.state !== "right";
  });
  if (!step) return null;
  const { name, asks, answers, suggests, fallback } = step;
  const { own, memory, pick, defaultProvider = "claude" } = setup;
  if (step.doneWhen) return { name, asks, answers: answers(own, memory, defaultProvider), pick: pick ?? 0 };
  const part = partOf(setup, step);
  // MoonVane's word is `setup`, also where it is there and doesn't run.
  if (!part || part.word || name === "MoonVane")
    return { name, asks, answers: answers(own, memory, defaultProvider), pick: pick ?? suggests?.(memory) ?? 0 };
  // Nothing here mends it, such as a tool that isn't there.
  const opts = fallback ? fallback(part, defaultProvider) : part.state === "out" ? [LOOK, SKIP] : [LOOK];
  return { name, asks: part.says, answers: opts, pick: pick ?? 0 };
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
    return on ? [before, ...filled(says, Math.min(columns - at, 52), "chosen")] : [before, ...says];
  });
  if (!words) return lines;
  const asks = `  ${FORM}: `;
  const typed: Line = [before, soft(asks), ...typedLine(words, columns - at + 2 - asks.length)];
  return [...lines, [], typed];
}

function activeStepLines(
  setup: Setup,
  next: NonNullable<ReturnType<typeof nextStep>>,
  at: number,
  columns: number,
): Line[] {
  const [first = "", ...more] = wrap(next.asks, Math.max(10, columns - at - 2)).map((line) => bold(line));
  const head: Line = [span("  "), span("›", "accent"), bold(` ${next.name.padEnd(17)} `)];
  const asks =
    at === 22
      ? [[...head, first || bold("")], ...more.map((line): Line => [span(" ".repeat(at)), line])]
      : [head, ...[first || bold(""), ...more].map((line): Line => [span(" ".repeat(at)), line])];
  return [...asks, [], ...answersOf(setup, next, at, columns), []];
}

function inactiveStepLine(setup: Setup, step: Step): Line {
  const { name, later, doneWhen } = step;
  const row = (mark: Line[number], says: string): Line => [span("  "), mark, span(` ${name.padEnd(17)} `), soft(says)];
  const done = doneWhen ? doneWhen(setup) : partOf(setup, step)?.state === "right" ? partOf(setup, step)?.says : null;
  if (done) return row(span(MARK.right, "done"), done);
  if (setup.skipped.includes(name)) return row(soft(MARK.out), "Skipped, you can add it later");
  return row(soft("○"), later);
}

function stepLines(setup: Setup, columns: number): Line[] {
  const at = columns < NARROW ? 4 : 22;
  const next = nextStep(setup);
  return stepsFor(setup).flatMap((step): Line[] =>
    step.name === next?.name && setup.parts
      ? activeStepLines(setup, next, at, columns)
      : [inactiveStepLine(setup, step)],
  );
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

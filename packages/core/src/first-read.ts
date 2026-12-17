// Claude's first read of a teammate's pull request (plan M3, F2; decision 0012): one read-only query in Klådler's
// worktree of the PR, which hands back a summary and the order to read the files in, as data.

import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { assertSubscription } from "./env.js";
import { isObject } from "./json-file.js";

/** What Claude is told about the pull request; the files are read from the worktree it runs in. */
export type FirstReadAsk = {
  title: string;
  author: string;
  /** Branch names, source then target. */
  source: string;
  target: string;
  /** The changed files, as the review view lists them, with what changed in each. */
  files: { path: string; status: string; added: number; removed: number }[];
};

/** A comment Claude suggests on a line of a changed file as the pull request has it (the new side). */
export type SuggestedComment = { path: string; line: number; text: string };

/** The preview's tags (board V-PRs): about how long a review takes, how many likely bugs, whether tests came with it. */
export type ReadSignals = { minutes: number; likelyBugs: number; testsAdded: boolean };

/**
 * One part of the pull request to read as a whole (board PRV-Chapters): what it is, its story in one line, what to
 * check in it, its files, and about how many minutes it takes (0: skim it).
 */
export type Chapter = { title: string; story: string; note: string; paths: string[]; minutes: number };

/** The kit the Overview's picture is drawn from (DESIGN.md › PR picture): Claude picks words, Klådler draws them. */
const SCENES = [
  "guard",
  "scope",
  "fix",
  "add",
  "remove",
  "move",
  "rework",
  "tests",
  "docs",
  "config",
  "speed",
] as const;
const PROPS = [
  "lock",
  "key",
  "card",
  "person",
  "people",
  "arrow-back",
  "check",
  "cross",
  "gear",
  "shield",
  "page",
  "eye-off",
] as const;
const SPOTS = ["left", "centre", "right", "above", "below"] as const;
export type Scene = (typeof SCENES)[number];
/** One of the PR's own parts in the picture, at a spot in its scene. */
export type PictureProp = { prop: (typeof PROPS)[number]; spot: (typeof SPOTS)[number] };

/**
 * A summary for the inbox's preview, every changed file once in the order to review them with why, the comments
 * Claude would leave, which the review view offers as drafts only you see (plan M3 T4), the chapters that hold
 * every changed file once, and the Overview picture's scene and props. `signals` and `chapters` are null, `scene`
 * null and `props` empty in reads kept from before they were asked for.
 */
export type FirstRead = {
  summary: string;
  order: { path: string; why: string }[];
  comments: SuggestedComment[];
  signals: ReadSignals | null;
  chapters: Chapter[] | null;
  scene: Scene | null;
  props: PictureProp[];
};

/** Main's message to the first read's process: the worktree to read in, and what to tell Claude. */
export type FirstReadRequest = { cwd: string; ask: FirstReadAsk };
/** The process's one answer. */
export type FirstReadReply = { type: "read"; read: FirstRead } | { type: "failed"; error: string };

export type ReadQuery = (params: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

/** Only tools that read: the branch is someone else's code, so nothing in it runs and nothing changes. */
const READ_TOOLS = ["Read", "Grep", "Glob"];

/** Where Claude reads a teammate's pull request, and how it is started. */
export type ReadConfig = { cwd: string; claudePath: string; env: Record<string, string | undefined>; query: ReadQuery };

/**
 * A query on a teammate's pull request (the first read, a push's read, a question): read tools only, neither the
 * branch's settings nor the user's, nothing asked of anyone, and the answer as data in `schema`'s shape.
 */
export function readOnlyOptions(cfg: ReadConfig, schema: Record<string, unknown>): Options {
  return {
    pathToClaudeCodeExecutable: cfg.claudePath,
    env: cfg.env,
    cwd: cfg.cwd,
    // Neither the branch's settings nor the user's: no hook, MCP server or allow rule runs here.
    settingSources: [],
    tools: READ_TOOLS,
    allowedTools: READ_TOOLS,
    // Anything not allowed above is refused, never asked: nobody is there to answer.
    permissionMode: "dontAsk",
    maxTurns: 40,
    systemPrompt: { type: "preset", preset: "claude_code" },
    outputFormat: { type: "json_schema", schema },
  };
}

/** Runs one read-only query and returns its checked answer; throws when it fails or isn't on the subscription. */
export async function readOnce<T>(
  prompt: string,
  schema: Record<string, unknown>,
  cfg: ReadConfig,
  what: string,
  parse: (output: unknown) => T,
): Promise<T> {
  for await (const msg of cfg.query({ prompt, options: readOnlyOptions(cfg, schema) })) {
    if (msg.type === "system" && msg.subtype === "init") assertSubscription(msg);
    if (msg.type === "result") {
      if (msg.subtype !== "success") throw new Error(`${what} stopped: ${msg.subtype}`);
      return parse(msg.structured_output);
    }
  }
  throw new Error(`${what} ended without a result`);
}

const SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string", description: "What the pull request does and what to look at, in at most 120 words." },
    order: {
      type: "array",
      items: {
        type: "object",
        properties: { path: { type: "string" }, why: { type: "string", description: "One short sentence." } },
        required: ["path", "why"],
      },
    },
    comments: {
      type: "array",
      description: "Comments worth leaving for the author, at most 10; empty when there is nothing to say.",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          line: { type: "integer", description: "The line in the file as the pull request has it." },
          text: { type: "string", description: "The comment, as a reviewer would write it to the author." },
        },
        required: ["path", "line", "text"],
      },
    },
    minutes: { type: "integer", description: "About how many minutes a careful review of this pull request takes." },
    likelyBugs: { type: "integer", description: "How many of the changes are likely bugs; 0 when none are." },
    testsAdded: { type: "boolean", description: "Whether the pull request adds or changes tests." },
    chapters: {
      type: "array",
      description: "The pull request split into parts to read one after another; every changed file in exactly one.",
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "A few words." },
          story: { type: "string", description: "What this part does, in one short sentence." },
          note: {
            type: "string",
            description: "What to check closely in it, in one or two sentences; empty if nothing.",
          },
          paths: { type: "array", items: { type: "string" } },
          minutes: { type: "integer", description: "About how many minutes it takes to read; 0 when a skim will do." },
        },
        required: ["title", "story", "note", "paths", "minutes"],
      },
    },
    scene: {
      type: "string",
      enum: SCENES,
      description:
        "The picture's scene, what the PR does: guard (a path closed by a gate), scope (a fence with who is inside and who stays out), fix (a broken line joined), add (a branch growing off the line), remove (a line that runs out), move (from one place to another), rework (a tangle that comes out straight), tests (ticked rings), docs (a page of lines), config (sliders), speed (a dot with streaks).",
    },
    props: {
      type: "array",
      description: "At most three of the PR's own parts to draw in the scene, each at a spot; empty when none fit.",
      items: {
        type: "object",
        properties: { prop: { type: "string", enum: PROPS }, spot: { type: "string", enum: SPOTS } },
        required: ["prop", "spot"],
      },
    },
  },
  required: ["summary", "order", "comments", "minutes", "likelyBugs", "testsAdded", "chapters", "scene", "props"],
};

function promptFor(ask: FirstReadAsk): string {
  const files = ask.files.map((f) => `- ${f.path} (${f.status}, +${f.added} −${f.removed})`).join("\n");
  return [
    `You are giving a reviewer a first read of a teammate's pull request: "${ask.title}" by ${ask.author},`,
    `from ${ask.source} into ${ask.target}. The working folder is the PR's source branch. Read the changed files and`,
    "what they touch, then write a short summary of what the PR does and where a reviewer should look closely, and",
    "list every changed file once in the order a reviewer should read them, with why. Then suggest comments the",
    "reviewer could leave on specific lines: real problems or questions only, not style nits or praise. Last, say about",
    "how long a careful review takes, how many changes are likely bugs, and whether tests were added. Then split the",
    "PR into a few chapters to read one after another, so a big PR reads like a few small ones: put every changed",
    "file in exactly one chapter, and generated, lock and other mechanical files in a chapter of their own. Then pick",
    "the picture of the PR: the scene word that says best what it does, and up to three props for its own parts.",
    "Changed files:",
    files,
  ].join("\n");
}

/** A first read from the query's structured result, checked where it leaves the SDK. */
export function firstReadOf(output: unknown, ask: FirstReadAsk): FirstRead {
  const { summary, order, comments, minutes, likelyBugs, testsAdded, chapters, scene, props } = (
    typeof output === "object" && output !== null ? output : {}
  ) as Record<string, unknown>;
  if (typeof summary !== "string" || !Array.isArray(order))
    throw new Error("Claude's first read came back without a summary");
  const changed = new Set(ask.files.map((f) => f.path));
  const listed = order
    .map((o: unknown) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>) : {}))
    .filter((o): o is { path: string; why: string } => typeof o.path === "string" && typeof o.why === "string")
    // Each changed file once, at its first place.
    .filter((o) => changed.delete(o.path));
  // Files Claude left out still get reviewed, after the ones it ordered.
  const seen = new Set(listed.map((o) => o.path));
  const rest = ask.files.filter((f) => !seen.has(f.path)).map((f) => ({ path: f.path, why: "" }));
  return {
    summary,
    order: [...listed, ...rest],
    comments: commentsOf(comments, ask),
    signals: signalsOf({ minutes, likelyBugs, testsAdded }),
    chapters: chaptersOf(chapters, ask),
    ...pictureOf(scene, props),
  };
}

/**
 * The picture's words, checked against the kit: an unknown scene gives none (the pulls scene, which has no props),
 * an unknown prop or spot is dropped, and only the first three props are kept. No error: the picture is decorative.
 */
export function pictureOf(scene: unknown, props: unknown): { scene: Scene | null; props: PictureProp[] } {
  if (!(SCENES as readonly unknown[]).includes(scene)) return { scene: null, props: [] };
  const kept = (Array.isArray(props) ? props : [])
    .filter(
      (p): p is PictureProp =>
        isObject(p) && (PROPS as readonly unknown[]).includes(p.prop) && (SPOTS as readonly unknown[]).includes(p.spot),
    )
    .slice(0, 3)
    .map(({ prop, spot }) => ({ prop, spot }));
  return { scene: scene as Scene, props: kept };
}

/**
 * The chapters, each changed file in the first one that names it; paths that aren't changed are dropped, a chapter
 * left with no file goes, and files no chapter names go in a last one. None when Claude gave no chapter.
 */
function chaptersOf(chapters: unknown, ask: FirstReadAsk): Chapter[] | null {
  if (!Array.isArray(chapters)) return null;
  const left = new Set(ask.files.map((f) => f.path));
  const named = chapters
    .map((c: unknown) => (typeof c === "object" && c !== null ? (c as Record<string, unknown>) : {}))
    .filter((c) => typeof c.title === "string" && c.title.trim() !== "" && Array.isArray(c.paths))
    .map((c) => ({
      title: String(c.title).trim(),
      story: typeof c.story === "string" ? c.story.trim() : "",
      note: typeof c.note === "string" ? c.note.trim() : "",
      paths: (c.paths as unknown[]).filter((p): p is string => typeof p === "string" && left.delete(p)),
      minutes: Number.isInteger(c.minutes) && (c.minutes as number) > 0 ? (c.minutes as number) : 0,
    }))
    .filter((c) => c.paths.length > 0);
  if (named.length === 0) return null;
  if (left.size === 0) return named;
  const rest = ask.files.filter((f) => left.has(f.path)).map((f) => f.path);
  return [...named, { title: "Other files", story: "The files no chapter took.", note: "", paths: rest, minutes: 0 }];
}

/** The tags, or null when one is missing or out of range: a wrong tag is worse than none. */
export function signalsOf(v: Record<string, unknown>): ReadSignals | null {
  const { minutes, likelyBugs, testsAdded } = v;
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  if (!count(minutes) || !count(likelyBugs) || typeof testsAdded !== "boolean") return null;
  return { minutes, likelyBugs, testsAdded };
}

/** Comments on lines of files the pull request keeps; a deleted file has no line to comment on. */
function commentsOf(comments: unknown, ask: FirstReadAsk): SuggestedComment[] {
  const kept = new Set(ask.files.filter((f) => f.status !== "deleted").map((f) => f.path));
  return (Array.isArray(comments) ? comments : [])
    .map((c: unknown) => (typeof c === "object" && c !== null ? (c as Record<string, unknown>) : {}))
    .filter(
      (c): c is SuggestedComment =>
        typeof c.path === "string" &&
        kept.has(c.path) &&
        Number.isInteger(c.line) &&
        (c.line as number) >= 1 &&
        typeof c.text === "string" &&
        c.text.trim() !== "",
    )
    .map(({ path, line, text }) => ({ path, line, text: text.trim() }));
}

/** Runs one first read in `cwd` and returns it; throws with why when the query fails or isn't on the subscription. */
export async function firstRead(ask: FirstReadAsk, cfg: ReadConfig): Promise<FirstRead> {
  return readOnce(promptFor(ask), SCHEMA, cfg, "Claude's first read", (output) => firstReadOf(output, ask));
}

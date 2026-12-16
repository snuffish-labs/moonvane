// Send feedback (plan step 8, F1): what the window's feedback view sends, checked where it enters main, and the
// folder it is saved as. No Electron import: main passes the context and the folder in.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** A mark on the screenshot, in the screenshot's own pixels; a pin has no size. */
export type Mark = { kind: "pin" | "box"; x: number; y: number; w: number; h: number; note: string };

/** What the feedback view sends when the user presses Send. */
export type FeedbackReport = {
  /** "What happened?": never empty. */
  summary: string;
  /** Where the window was, such as "Review · Fix sheet height"; null when the user left it out. */
  view: string | null;
  marks: Mark[];
  /** The screenshot with the marks drawn on it, as a PNG data URL. */
  marked: string;
  /** The screenshot as it was, when the user chose to add it. */
  original: string | null;
  /** Whether to add the version and commit, and the sessions with the end of main's log. */
  version: boolean;
  logs: boolean;
};

/** What main adds that the page doesn't know. */
export type FeedbackContext = { version: string; diagnostics: string; home: string };

const PNG = "data:image/png;base64,";
const KINDS = ["pin", "box"] as const;

/** The report from the page, checked once: anything else is refused with why. */
export function parseReport(value: unknown): FeedbackReport {
  if (typeof value !== "object" || value === null) throw new Error("The feedback is not an object");
  const r = value as Record<string, unknown>;
  const text = (key: string) => {
    if (typeof r[key] !== "string") throw new Error(`The feedback's ${key} is not text`);
    return r[key];
  };
  const summary = text("summary").trim();
  if (!summary) throw new Error("The feedback says nothing about what happened");
  const marked = text("marked");
  if (!marked.startsWith(PNG)) throw new Error("The marked screenshot is not a PNG");
  const original = r.original === null ? null : text("original");
  if (original !== null && !original.startsWith(PNG)) throw new Error("The screenshot is not a PNG");
  if (!Array.isArray(r.marks)) throw new Error("The feedback's marks are not a list");
  return {
    summary,
    view: r.view === null ? null : text("view"),
    marks: r.marks.map(parseMark),
    marked,
    original,
    version: r.version === true,
    logs: r.logs === true,
  };
}

function parseMark(value: unknown): Mark {
  const m = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const kind = KINDS.find((k) => k === m.kind);
  const { x, y, w, h, note } = m;
  const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  if (!kind || !num(x) || !num(y) || !num(w) || !num(h) || typeof note !== "string") {
    throw new Error("A mark on the screenshot is not a pin or a box");
  }
  return { kind, x, y, w, h, note };
}

/**
 * Shapes of secrets that end up in logs by accident, each with what it becomes: GitHub and Anthropic tokens, Azure
 * DevOps PATs (52 characters of a–z and 0–9), bearer and basic auth, and the value of `token=`-like pairs.
 */
const SECRETS: readonly [RegExp, string][] = [
  [/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{20,}/g, "[removed]"],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/g, "[removed]"],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi, "$1 [removed]"],
  [/\b(token|key|secret|password|pat|authorization)(["']?\s*[:=]\s*["']?)[^\s"',;]{8,}/gi, "$1$2[removed]"],
  [/\b[a-z0-9]{52}\b/g, "[removed]"],
];

/** Text that leaves the machine: the home folder as `~`, and anything shaped like a secret taken out. */
export function redact(text: string, home: string): string {
  let out = home ? text.split(home).join("~") : text;
  for (const [shape, by] of SECRETS) out = out.replace(shape, by);
  return out;
}

const MARK_NAMES = { pin: "Pin", box: "Box" } as const;

/** feedback.md: what happened, then each mark by its number as on the screenshot, then what was added. */
export function feedbackMarkdown(report: FeedbackReport, ctx: FeedbackContext, at: Date): string {
  const marks = report.marks.map((m, i) => {
    const where = m.kind === "pin" ? `at ${m.x}, ${m.y}` : `${m.w}×${m.h} at ${m.x}, ${m.y}`;
    return `${i + 1}. ${MARK_NAMES[m.kind]} ${where}: ${m.note.trim() || "(no note)"}`;
  });
  return redact(
    [
      `# Feedback, ${at.toISOString()}`,
      "",
      report.summary,
      "",
      ...(report.view === null ? [] : [`View: ${report.view}`]),
      ...(report.version ? [`Version: ${ctx.version}`] : []),
      "",
      "## On the screenshot",
      "",
      "`screenshot.png` has each mark with its number.",
      "",
      ...(marks.length > 0 ? marks : ["No marks."]),
      "",
      ...(report.logs ? ["Sessions and the end of main.log are in `context.txt`.", ""] : []),
      ...(report.original === null ? [] : ["`original.png` is the screenshot without marks.", ""]),
    ].join("\n"),
    ctx.home,
  );
}

/** The folder's name: the time it was sent, sortable, safe on every file system. */
export function folderName(at: Date): string {
  return at
    .toISOString()
    .replace(/\.\d+Z$/, "")
    .replace(/[T:]/g, "-");
}

/** Writes the report as a folder in `dir` and resolves with the folder's path. */
export async function saveFeedback(dir: string, report: FeedbackReport, ctx: FeedbackContext, at: Date) {
  const folder = join(dir, folderName(at));
  await mkdir(folder, { recursive: true });
  const png = (url: string) => Buffer.from(url.slice(PNG.length), "base64");
  await writeFile(join(folder, "feedback.md"), feedbackMarkdown(report, ctx, at));
  await writeFile(join(folder, "screenshot.png"), png(report.marked));
  if (report.original !== null) await writeFile(join(folder, "original.png"), png(report.original));
  if (report.logs) await writeFile(join(folder, "context.txt"), redact(ctx.diagnostics, ctx.home));
  return folder;
}

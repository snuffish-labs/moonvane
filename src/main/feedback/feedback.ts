// Send feedback (plan step 8): what the window's feedback view sends, checked where it enters main, and the
// folder it is saved as. No Electron import: main passes the context and the folder in.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** A point on the screenshot, in its own pixels. */
export type Point = [x: number, y: number];

/**
 * A mark on the screenshot, in the screenshot's own pixels, with its note: a pin (no size), a box, a pen stroke by its
 * points, or an arrow from its tail to the point it points at.
 */
export type Mark = (
  | { kind: "pin"; x: number; y: number; w: number; h: number }
  | { kind: "box"; x: number; y: number; w: number; h: number }
  | { kind: "pen"; points: Point[] }
  | { kind: "arrow"; from: Point; to: Point }
) & { note: string };

/** What the feedback view sends when the user presses Send. */
export type FeedbackReport = {
  /** "What happened?": empty only when a mark's note says it. */
  summary: string;
  /** Where the window was, such as "Review · Fix sheet height"; null when the user left it out. */
  view: string | null;
  marks: Mark[];
  /** The screenshot with the marks drawn on it, as a PNG data URL. */
  marked: string;
  /** The screenshot as it was, when the user chose to add it. */
  original: string | null;
  /** More screenshots the user pasted or picked, as PNG data URLs, sent as they are (`screenshot-2.png` on). */
  more: string[];
  /** Whether to add the version and commit, and the sessions with the end of main's log. */
  version: boolean;
  logs: boolean;
};

/** What Send did: the folder it saved (home as `~`), and the issue it filed or why it couldn't. */
export type FeedbackSent = { folder: string; issue: { number: number; url: string } | { error: string } };

/** What main adds that the page doesn't know. */
export type FeedbackContext = { version: string; diagnostics: string; home: string };

const PNG = "data:image/png;base64,";
/** The most points a pen stroke keeps; the view thins a longer one. */
export const MAX_POINTS = 500;

/** The report from the page, checked once: anything else is refused with why. */
export function parseReport(value: unknown): FeedbackReport {
  if (typeof value !== "object" || value === null) throw new Error("The feedback is not an object");
  const r = value as Record<string, unknown>;
  const text = (key: string) => {
    if (typeof r[key] !== "string") throw new Error(`The feedback's ${key} is not text`);
    return r[key];
  };
  const summary = text("summary").trim();
  const marked = text("marked");
  if (!marked.startsWith(PNG)) throw new Error("The marked screenshot is not a PNG");
  const original = r.original === null ? null : text("original");
  if (original !== null && !original.startsWith(PNG)) throw new Error("The screenshot is not a PNG");
  if (!Array.isArray(r.marks)) throw new Error("The feedback's marks are not a list");
  if (!Array.isArray(r.more)) throw new Error("The feedback's other screenshots are not a list");
  const more = r.more.map((m) => {
    if (typeof m !== "string" || !m.startsWith(PNG)) throw new Error("One of the other screenshots is not a PNG");
    return m;
  });
  const marks = r.marks.map(parseMark);
  if (!summary && !marks.some((m) => m.note.trim())) {
    throw new Error("The feedback says nothing: no word on what happened and no note on a mark");
  }
  return {
    summary,
    view: r.view === null ? null : text("view"),
    marks,
    marked,
    original,
    more,
    version: r.version === true,
    logs: r.logs === true,
  };
}

function parseMark(value: unknown): Mark {
  const m = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
  const point = (p: unknown): p is Point => Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]);
  const { kind, x, y, w, h, note, points, from, to } = m;
  if (typeof note !== "string") throw new Error("A mark on the screenshot has no note");
  if (kind === "pin" && num(x) && num(y)) return { kind, x, y, w: 0, h: 0, note };
  if (kind === "box" && num(x) && num(y) && num(w) && num(h)) return { kind, x, y, w, h, note };
  if (kind === "arrow" && point(from) && point(to)) return { kind, from, to, note };
  const stroke = Array.isArray(points) && points.length >= 2 && points.length <= MAX_POINTS && points.every(point);
  if (kind === "pen" && stroke) return { kind, points, note };
  throw new Error("A mark on the screenshot is not a pin, box, pen stroke or arrow");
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

const MARK_NAMES = { pin: "Pin", box: "Box", pen: "Pen", arrow: "Arrow" } as const;

/** Where a mark is, in words Claude can match to the screenshot. */
function placeOf(m: Mark): string {
  const at = ([x, y]: Point) => `${x}, ${y}`;
  if (m.kind === "pin") return `at ${at([m.x, m.y])}`;
  if (m.kind === "arrow") return `from ${at(m.from)} to ${at(m.to)}`;
  if (m.kind === "box") return `${m.w}×${m.h} at ${at([m.x, m.y])}`;
  const xs = m.points.map((p) => p[0]);
  const ys = m.points.map((p) => p[1]);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return `over ${Math.max(...xs) - left}×${Math.max(...ys) - top} at ${at([left, top])}`;
}

/** feedback.md: what happened, then each mark by its number as on the screenshot, then what was added. */
export function feedbackMarkdown(report: FeedbackReport, ctx: FeedbackContext, at: Date): string {
  const marks = report.marks.map((m, i) => {
    return `${i + 1}. ${MARK_NAMES[m.kind]} ${placeOf(m)}: ${m.note.trim() || "(no note)"}`;
  });
  return redact(
    [
      `# Feedback, ${at.toISOString()}`,
      "",
      ...(report.summary ? [report.summary, ""] : []),
      ...(report.view === null ? [] : [`View: ${report.view}`]),
      ...(report.version ? [`Version: ${ctx.version}`] : []),
      "",
      "## On the screenshot",
      "",
      "`screenshot.png` has each mark with its number.",
      "",
      ...(marks.length > 0 ? marks : ["No marks."]),
      "",
      ...(report.more.length > 0
        ? [
            "## More screenshots",
            "",
            "As they were added, without marks:",
            "",
            ...report.more.map((_, i) => `- \`${moreName(i)}\``),
            "",
          ]
        : []),
      ...(report.logs ? ["Sessions and the end of main.log are in `context.txt`.", ""] : []),
      ...(report.original === null ? [] : ["`original.png` is the screenshot without marks.", ""]),
    ].join("\n"),
    ctx.home,
  );
}

/** The file the `i`th other screenshot is saved as, after the marked one: `screenshot-2.png`, `screenshot-3.png`, … */
export const moreName = (i: number) => `screenshot-${i + 2}.png`;
/** The issue's title: the first line of what happened, else of the first mark's note, cleaned before it is cut. */
export function titleOf(report: FeedbackReport, home: string): string {
  const text = report.summary || report.marks.find((m) => m.note.trim())?.note.trim() || "";
  return redact(text.split("\n")[0] ?? "", home).slice(0, 80);
}

/** The folder's name: the time it was sent, sortable, safe on every file system. */
export function folderName(at: Date): string {
  return at
    .toISOString()
    .replace(/\.\d+Z$/, "")
    .replace(/[T:]/g, "-");
}

/** The PNG in a data URL the report carries. */
export function pngOf(url: string): Buffer {
  return Buffer.from(url.slice(PNG.length), "base64");
}

/**
 * Writes the report as a folder in `dir`. Resolves with the folder's path and the cleaned text written there (the
 * context is empty when the user left it out), for the issue.
 */
export async function saveFeedback(dir: string, report: FeedbackReport, ctx: FeedbackContext, at: Date) {
  const folder = join(dir, folderName(at));
  await mkdir(folder, { recursive: true });
  const markdown = feedbackMarkdown(report, ctx, at);
  const context = report.logs ? redact(ctx.diagnostics, ctx.home) : "";
  await writeFile(join(folder, "feedback.md"), markdown);
  await writeFile(join(folder, "screenshot.png"), pngOf(report.marked));
  if (report.original !== null) await writeFile(join(folder, "original.png"), pngOf(report.original));
  for (const [i, png] of report.more.entries()) await writeFile(join(folder, moreName(i)), pngOf(png));
  if (report.logs) await writeFile(join(folder, "context.txt"), context);
  return { folder, markdown, context };
}

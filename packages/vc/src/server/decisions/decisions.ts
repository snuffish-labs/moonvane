import { chmodSync, renameSync, writeFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import {
  logParts,
  mixText,
  namedMd,
  type ResultFieldValues,
  recommendationNote,
  scoreTable,
  verdictText,
} from "../../shared/result-fields.js";
import { RESULTS_LOG, readJsonl } from "../session/session-store.js";
import { latestRecords } from "./skill-record-lines.js";

/** A pick line in `results.jsonl`, as ScreenBroker.submit writes it. Lines with a `type` are other events. */
export type PickLine = ResultFieldValues & {
  screen: string;
  /** The earlier screen this one is a new version of, when it is one. */
  replaces?: string;
  choices?: string[];
  labels?: Record<string, string>;
  recommended?: string[];
  followedRecommendation?: boolean | null;
  head?: string | null;
  message?: string;
  timestamp?: number;
  /** "vc show": a terminal session sent the screen with the retired `vc show` (older logs). */
  via?: string;
};

/** The `via` of a pick made on a screen that the retired `vc show` sent; older logs still hold it. */
export const VIA_VC_SHOW = "vc show";

/** The intro line of `decisions.md`. */
export const DECISIONS_INTRO =
  "One entry per screen sent in this session, oldest first. vc writes this file from `results.jsonl`; edits are overwritten.";

export type RenderOptions = {
  /** Heading level of each entry (2: `##`); the `# Decisions` title is left out when it is above 2. */
  level?: number;
  /** The line under the title; null leaves it out. */
  intro?: string | null;
  /** The folder `decisions.md` is in: a skill record's file is named relative to it (default: its base name). */
  dir?: string;
};

type LogLine = Record<string, unknown>;

/** Every parseable line of a run's `results.jsonl`, oldest first; a torn last line is skipped. */
export const readResultsLog = (dir: string): LogLine[] => readJsonl(join(dir, RESULTS_LOG));

const named = namedMd;

export { mixText, scoreTable, verdictText };

function renderPickEntry(
  p: PickLine,
  index: number,
  level: number,
  build: { head: string | null; compare: string } | undefined,
): string[] {
  const out = [`${"#".repeat(level)} ${index + 1}. ${p.screen}`, ""];
  if (p.via === VIA_VC_SHOW) out.push("- **From:** a terminal session (`vc show`)");
  const choices = p.choices ?? [];
  const rec = p.recommended ?? [];
  out.push(`- **Picked:** ${choices.length ? choices.map((c) => named(c, p.labels)).join(", ") : "no option"}`);
  const extra = logParts(p);
  out.push(...extra.items);
  if (rec.length) {
    out.push(
      `- **Recommended:** ${rec.map((c) => named(c, p.labels)).join(", ")} (${recommendationNote(p.followedRecommendation, p.confidence, "**overridden**")})`,
    );
  }
  out.push(`- **Code at:** ${p.head ? `\`${p.head.slice(0, 12)}\`` : "not a git checkout"}`);
  if (typeof p.timestamp === "number") out.push(`- **When:** ${new Date(p.timestamp).toISOString()}`);
  if (build) {
    out.push(
      `- **Build approved:** ${build.head ? `at \`${build.head.slice(0, 12)}\`` : "outside git"}${build.compare ? ` (${build.compare})` : ""}`,
    );
  }
  const message = (p.message ?? "").trim();
  if (message) out.push("", ...message.split("\n").map((l) => `> ${l}`.trimEnd()));
  for (const t of extra.tables) out.push("", ...t.lines);
  out.push("");
  return out;
}

function collectApprovedCompares(lines: LogLine[]): Map<string, { head: string | null; compare: string }> {
  const approved = new Map<string, { head: string | null; compare: string }>();
  for (const l of lines) {
    if (l.type === "compare-approved" && typeof l.screen === "string") {
      approved.set(l.screen, {
        head: typeof l.head === "string" ? l.head : null,
        compare: typeof l.compare === "string" ? l.compare : "",
      });
    }
  }
  return approved;
}

/**
 * `decisions.md`: one entry per screen the user sent, oldest first, with what they picked, what Claude
 * recommended, whether they followed it, the commit the code was at, and their message.
 */
export function renderDecisions(lines: LogLine[], opts: RenderOptions = {}): string {
  const level = opts.level ?? 2;
  const intro = opts.intro === undefined ? DECISIONS_INTRO : opts.intro;
  const picks = lines.filter((l) => !("type" in l) && typeof l.screen === "string") as PickLine[];
  const approved = collectApprovedCompares(lines);
  const lastPick = new Map(picks.map((p, i) => [p.screen, i]));
  const out = level <= 2 ? ["# Decisions", ""] : [];
  if (intro !== null) out.push(intro, "");
  if (!picks.length) out.push("Nothing sent yet.", "");
  for (let i = 0; i < picks.length; i++) {
    const p = picks[i];
    if (!p) continue;
    const build = lastPick.get(p.screen) === i ? approved.get(p.screen) : undefined;
    out.push(...renderPickEntry(p, i, level, build));
  }
  out.push(...recordsList(lines, level, opts.dir));
  return out.join("\n");
}

/** The **Records** list: per skill and slug, the latest note a skill saved with `save_skill_record`. */
function recordsList(lines: LogLine[], level: number, dir?: string): string[] {
  const records = latestRecords(lines);
  if (!records.length) return [];
  const out = [
    `${"#".repeat(level)} Records`,
    "",
    "Notes the vc skills saved (`save_skill_record`), the latest per skill and slug.",
    "",
  ];
  for (const r of records)
    out.push(
      `- **${r.skill}** \`${r.slug}\`: \`${dir ? relative(dir, r.path) : basename(r.path)}\`, ${new Date(r.timestamp).toISOString()}`,
    );
  out.push("");
  return out;
}

/**
 * Rewrites `decisions.md` beside `results.jsonl`: temp file, then rename, mode 0600. `inherited` are the
 * lines of earlier runs this session continues (vc --continue, Resume, a fork from History).
 */
export function writeDecisions(dir: string, inherited: LogLine[] = []): void {
  const path = join(dir, "decisions.md");
  const tmp = `${path}.${process.pid}.tmp`;
  // Earlier runs of the same session first: their lines are all older than this run's.
  writeFileSync(tmp, renderDecisions([...inherited, ...readResultsLog(dir)], { dir }), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

/** Whether the picks followed the recommendation: null when there was none, or nothing was picked. */
export function followedRecommendation(choices: string[], recommended: string[] | undefined): boolean | null {
  if (!recommended?.length || !choices.length) return null;
  return choices.every((c) => recommended.includes(c));
}

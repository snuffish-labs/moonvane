// The runs of the pipelines by how they stand (board PI-runs): what goes on now, and how each pipeline went last on each
// branch.

import type { Kept } from "@moonvane/azure-devops/protocol";
import { isGoing, lastOfEach, type PipelineRun, queueOf } from "@moonvane/pulls/protocol";
import type { TabWords } from "../groups.js";
import { onGitHub } from "../host.js";

export type RunGroups = { going: PipelineRun[]; failed: PipelineRun[]; passed: PipelineRun[] };

const ended = (run: PipelineRun) => run.finished ?? run.queued;
const begun = (run: PipelineRun) => run.started ?? run.queued;

/**
 * What goes on now, the first to start first and what waits after it; then the last run that passed or failed of each
 * pipeline on each branch, the last to end first and a main branch's failures before the others.
 */
export function groupRuns(runs: readonly PipelineRun[]): RunGroups {
  const going = runs
    .filter(isGoing)
    .sort((a, b) => Number(a.state === "queued") - Number(b.state === "queued") || begun(a).localeCompare(begun(b)));
  const last = lastOfEach(runs);
  last.sort((a, b) => ended(b).localeCompare(ended(a)));
  return {
    going,
    failed: last.filter((r) => r.state === "failed").sort((a, b) => Number(b.onDefault) - Number(a.onDefault)),
    passed: last.filter((r) => r.state === "passed"),
  };
}

/** How long ago a pipeline passed last for it to stand folded, in days. */
export const OLD_DAYS = 30;

/** What passed last, apart by whether it ended over `OLD_DAYS` ago. */
export function partOld(passed: readonly PipelineRun[], now: number): { recent: PipelineRun[]; old: PipelineRun[] } {
  const isOld = (run: PipelineRun) => now - Date.parse(ended(run)) > OLD_DAYS * 24 * 60 * 60_000;
  return { recent: passed.filter((r) => !isOld(r)), old: passed.filter(isOld) };
}

/** The names once each, and how many more there are after three. */
export function someOf(names: readonly string[]): string {
  const each = [...new Set(names)];
  return each.length > 3 ? `${each.slice(0, 3).join(", ")} and ${each.length - 3} more` : listed(each);
}

const listed = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The sentence over the list: whether a main branch fails, and what goes on now. */
export function runsHeadline({ going, failed, passed }: RunGroups): { lead: string; rest: string } {
  const broken = failed.filter((r) => r.onDefault);
  const where = [...new Set(broken.map((r) => r.repository))];
  const branches = [...new Set(broken.map((r) => r.branch))];
  const branch = branches.length === 1 ? branches[0] : "The main branch";
  const lead =
    broken.length > 0
      ? `${branch} is failing in ${where.length > 3 ? `${where.length} repositories` : listed(where)}.`
      : failed.length > 0 || passed.length === 0
        ? "No main branch is failing."
        : "Everything passed last.";
  const waits = going.filter((r) => r.state === "queued").length;
  const runs = going.length - waits;
  const on = runs === 1 ? "1 run goes on now" : `${runs} runs go on now`;
  const waiting = `${waits} ${waits === 1 ? "waits" : "wait"} to start`;
  if (going.length === 0) return { lead, rest: "Nothing runs now." };
  if (waits === 0) return { lead, rest: `${on}.` };
  return { lead, rest: runs === 0 ? `${waiting}.` : `${on} and ${waiting}.` };
}

/**
 * How many failed last, run now and wait to start, in words for a short place; null for none. `passed` stands alone, and
 * only when all of them could be read.
 */
export function standsIn({ going, failed, passed }: RunGroups, partly: boolean) {
  const waits = going.filter((r) => r.state === "queued").length;
  const runs = going.length - waits;
  return {
    failed: failed.length > 0 ? `${failed.length} failed` : null,
    running: runs > 0 ? `${runs} ${runs === 1 ? "runs" : "run"}` : null,
    waits: waits > 0 ? `${waits} ${waits === 1 ? "waits" : "wait"}` : null,
    passed: !partly && passed.length > 0 && failed.length + going.length === 0 ? "All passed" : null,
  };
}

/** Where it ran: its pull request as its host writes it, or its branch. */
export function branchOf(run: PipelineRun): string {
  // One pushed to the main branch, though a pull request goes from there.
  if (run.pull !== null && !run.onDefault) return `${onGitHub(run) ? "#" : "!"}${run.pull}`;
  return queueOf(run) === null ? (run.branch ?? "") : "merge queue";
}

/** What tells a run apart under its title: its pipeline, or its number where the title is the pipeline's name. */
export const apartBy = (run: PipelineRun): string => (run.title === run.pipeline ? run.number : run.pipeline);

/** The status bar's words, and the breadcrumb's, while the tab shows. */
export function runsWords(read: Kept<PipelineRun>): TabWords {
  if (read.state !== "synced") return { crumb: "Pipelines", status: "Nothing read yet" };
  const { going, failed } = groupRuns(read.items);
  const runs = going.length === 1 ? "1 runs now" : `${going.length} run now`;
  return {
    crumb: "Pipelines",
    status: `${going.length === 0 ? "Nothing runs now" : runs}, ${failed.length || "none"} failed last`,
  };
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
/** How long something took without the `waited` milliseconds it stood still: `41s`, `4m 6s`, `1h 20m`. */
export function lasted(from: string | null, to: string | null, waited = 0): string {
  if (from === null || to === null) return "";
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from) - waited) / 1000));
  if (s < MINUTE) return `${s}s`;
  const [big, small, unit, part] = s < HOUR ? [Math.floor(s / MINUTE), s % MINUTE, "m", "s"] : hours(s);
  return small === 0 ? `${big}${unit}` : `${big}${unit} ${small}${part}`;
}
const hours = (s: number) => [Math.floor(s / HOUR), Math.floor((s % HOUR) / MINUTE), "h", "m"] as const;

/** Which part of a run its log is read of: a step, or its job for null. */
export type Part = { job: string; step: string | null };

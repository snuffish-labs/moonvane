// A plan's phases from its plan.md (plan M4, HO2a; decision 0017): the headings that carry checkboxes are the phases,
// at the heading level where most of them do.

/**
 * One phase: its place in the plan (from 1), its name, whether it is done, and its checkboxes still open. `headed` is
 * the number its heading has when that isn't its place, as after a phase is put in before it.
 */
export type PlanPhase = { number: number; name: string; done: boolean; open: string[]; headed?: number };
/** The plan's `#` title, when it has one, and its phases in order. */
export type Plan = { title: string | null; phases: PlanPhase[] };
/** A phase of a plan being written: its name, and what is done in it, a line each. */
export type DraftPhase = { name: string; steps: string[] };
/** A plan being written, before it is a file: its name, what it is for, its phases in order, and an optional scope note. */
export type PlanDraft = {
  name: string;
  goal: string | null;
  phases: DraftPhase[];
  /** Present when Claude flags that the goal is too large for one plan (PL15). */
  note?: string;
};

/** `- [ ] step`, `* [x] step`, `1. ✓ step`: a list item with a box, or with a tick as this repo's own plan writes. */
const BOX = /^\s*(?:[-*+]|\d+[.)])\s+(\[[ xX]\]|✓)\s*(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const FENCE = /^\s*(```|~~~)/;
/** A heading's own tick: ✓ anywhere in it, or a checked box before it. */
const TICKED = /✓|^\[[xX]\]/;
/** A number before the name: `2.`, `2)`, `Phase 2:`, `Phase 2`. */
const NUMBER = /^(?:phase\s+(\d+)\s*[.):·—-]?|(\d+)[.)])\s*/i;

type Heading = { level: number; text: string; boxes: { checked: boolean; text: string }[] };

/** The headings in order, each with the boxes right under it; code blocks are left out. */
function headingsOf(markdown: string): Heading[] {
  const headings: Heading[] = [];
  let fenced = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE.test(line)) fenced = !fenced;
    if (fenced) continue;
    const h = HEADING.exec(line);
    if (h) headings.push({ level: (h[1] ?? "").length, text: h[2] ?? "", boxes: [] });
    const box = BOX.exec(line);
    if (box) headings.at(-1)?.boxes.push({ checked: box[1] !== "[ ]", text: (box[2] ?? "").trim() });
  }
  return headings;
}

/** Phases from a plan file's Markdown; throws when no heading carries a checkbox, as a file that isn't a plan. */
export function readPlan(markdown: string): Plan {
  const headings = headingsOf(markdown);
  // A heading carries the boxes in its section: its own, and those under deeper headings before the next of its level.
  const carried = headings.map((h, i) => {
    const end = headings.findIndex((n, j) => j > i && n.level <= h.level);
    return { ...h, boxes: headings.slice(i, end === -1 ? undefined : end).flatMap((s) => s.boxes) };
  });
  const candidates = carried.filter((h) => h.level > 1 && (h.boxes.length > 0 || TICKED.test(h.text)));
  const counts = new Map<number, number>();
  for (const h of candidates) counts.set(h.level, (counts.get(h.level) ?? 0) + 1);
  // The level most phases sit at; on a tie, the higher one (fewer #).
  const level = [...counts].sort(([a, n], [b, m]) => m - n || a - b)[0]?.[0];
  if (level === undefined) throw new Error("The plan has no phases: no heading has checkboxes under it");
  const title = headings.find((h) => h.level === 1)?.text.trim() || null;
  const phases = candidates
    .filter((h) => h.level === level)
    .map((h, i) => {
      const text = h.text
        .replace(/✓/g, "")
        .trim()
        .replace(/^\[[ xX]\]\s*/, "");
      const own = NUMBER.exec(text);
      const headed = Number(own?.[1] ?? own?.[2] ?? i + 1);
      return {
        number: i + 1,
        name: text.replace(NUMBER, "").trim(),
        done: TICKED.test(h.text) || (h.boxes.length > 0 && h.boxes.every((b) => b.checked)),
        open: h.boxes.filter((b) => !b.checked).map((b) => b.text),
        ...(headed === i + 1 ? {} : { headed }),
      };
    });
  return { title, phases };
}

/** What a pasted line starts with that the file writes itself: a tick, a box, `##` or a number, each with its space. */
const MARKS = /^(?:✓|(?:\[[ xX]\]|#+)(?:\s|$)|\d+[.)]\s|phase\s+\d+\s*[.):·—-]\s)\s*/i;

/** A draft's text as the one line the file has room for, without the marks that `readPlan` would take for its own. */
function lineOf(text: string): string {
  let line = text.replace(/\s+/g, " ").trim();
  while (MARKS.test(line)) line = line.replace(MARKS, "");
  return line;
}

/** A heading's text: a ✓ anywhere in a phase's heading says it is done, and closing `#`s aren't part of its name. */
const headingOf = (text: string) => lineOf(text.replace(/✓/g, " ")).replace(/(?:\s+#+)+$/, "");

/**
 * A draft as the plan file `readPlan` reads the same phases from. A phase without steps gets one, its own name, since
 * only a heading with a checkbox is a phase; one with neither is left out. Throws when the plan or a phase with steps
 * has no name, or no phase is left.
 */
export function planMarkdown(draft: PlanDraft): string {
  const name = headingOf(draft.name);
  if (!name) throw new Error("The plan has no name");
  const phases = draft.phases.flatMap((phase, i) => {
    const heading = headingOf(phase.name);
    const steps = phase.steps.map(lineOf).filter(Boolean);
    if (!heading && steps.length > 0) throw new Error(`Phase ${i + 1} has steps but no name`);
    return heading ? [{ heading, steps: steps.length > 0 ? steps : [heading] }] : [];
  });
  if (phases.length === 0) throw new Error("The plan has no phases");
  const goal = lineOf(draft.goal ?? "");
  const sections = [
    `# ${name}`,
    ...(goal ? [`Goal: ${goal}`] : []),
    ...phases.map(({ heading, steps }, i) =>
      [`## ${i + 1}. ${heading}`, "", ...steps.map((step) => `- [ ] ${step}`)].join("\n"),
    ),
  ];
  return `${sections.join("\n\n")}\n`;
}

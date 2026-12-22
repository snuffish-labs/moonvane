import type { FieldChange, ItemChange, LinkChange } from "@moonvane/azure-devops/protocol";
import { linesOf } from "./RichText.js";

/** One thing a change did, after who did it; `before` and `after` are the lines it replaced and put there. */
export type Did = { says: string; before?: string[]; after?: string[] };

/** Azure DevOps wraps a text it keeps as HTML in an element; one kept as Markdown can only mention some. */
const MARKUP = /^\s*<[a-z]/i;
const DATE = /^\d{4}-\d\d-\d\dT[\d:.]+Z$/;
const HOURS = /^(?:remaining work|completed work|original estimate)$/;
/** How many lines of a changed text show. */
const MOST = 6;

function readable({ field }: FieldChange, value: string | null): string[] {
  if (value === null) return [];
  if (DATE.test(value)) return [new Date(value).toLocaleDateString([], { dateStyle: "medium" })];
  if (HOURS.test(field)) return [`${value} h`];
  return linesOf({ format: field !== "title" && MARKUP.test(value) ? "html" : "markdown", text: value });
}

const cut = (lines: string[]) =>
  lines.length > MOST ? [...lines.slice(0, MOST - 1), `and ${lines.length - MOST + 1} more lines`] : lines;

/** The lines that differ, without those around them that stayed. */
function changed(before: string[], after: string[]): { before: string[]; after: string[] } {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start++;
  let end = 0;
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  return {
    before: cut(before.slice(start, before.length - end)),
    after: cut(after.slice(start, after.length - end)),
  };
}

const lastOf = (path: string | null) => path?.split("\\").at(-1) ?? null;

function assigned(before: string | null, after: string | null, by: string): string {
  if (after === null) return before === by ? "gave it up" : `took ${before} off it`;
  if (after !== by) return `gave it to ${after}`;
  return before === null ? "took it" : `took it from ${before}`;
}

function fieldDid(change: FieldChange, by: string): Did {
  const { field, before, after } = change;
  if (field === "assigned to") return { says: assigned(before, after, by) };
  if ((field === "state" || field === "iteration path") && after !== null) {
    const from = before === null ? "" : ` from ${lastOf(before)}`;
    return { says: `moved it${from} to ${lastOf(after)}` };
  }
  const verb = before === null ? "set" : after === null ? "cleared" : "changed";
  return { says: `${verb} the ${field}`, ...changed(readable(change, before), readable(change, after)) };
}

const NAMED: Record<Exclude<LinkChange["kind"], "task">, [added: string, removed: string]> = {
  pull: ["linked !", "unlinked !"],
  branch: ["linked the branch ", "unlinked the branch "],
  commit: ["linked the commit ", "unlinked the commit "],
  file: ["attached ", "removed "],
  parent: ["put it under #", "took it out of #"],
  item: ["linked #", "unlinked #"],
  page: ["linked ", "unlinked "],
  other: ["added a link: ", "removed a link: "],
};

function linkDid(links: LinkChange[]): Did[] {
  const tasks = (removed: boolean) => {
    const names = links.filter((l) => l.kind === "task" && (l.removed ?? false) === removed).map((l) => `#${l.name}`);
    const [verb, task] = [removed ? "removed" : "added", names.length === 1 ? "task" : "tasks"];
    return names.length > 0 ? [{ says: `${verb} the ${task} ${names.join(", ")}` }] : [];
  };
  const others = links.flatMap(({ kind, name, removed }) =>
    kind === "task" ? [] : [{ says: `${NAMED[kind][removed ? 1 : 0]}${name}` }],
  );
  return [...tasks(false), ...tasks(true), ...others];
}

/** What a change did, in words. */
export function didOf({ created, commented, fields, links, by }: ItemChange): Did[] {
  if (created) return [{ says: "created it" }];
  return [...fields.map((f) => fieldDid(f, by.name)), ...linkDid(links), ...(commented ? [{ says: "commented" }] : [])];
}

/** "Today 09:41", "Fri 16:20" within a week, and then the date. */
export function stampOf(iso: string, now: number): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const today = new Date(now);
  if (at.toDateString() === today.toDateString()) return `Today ${time}`;
  if (now - at.getTime() < 6 * 24 * 3_600_000) return `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
  const year = at.getFullYear() === today.getFullYear() ? {} : { year: "numeric" as const };
  return `${at.toLocaleDateString([], { day: "numeric", month: "short", ...year })} ${time}`;
}

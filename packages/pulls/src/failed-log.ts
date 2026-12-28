// What Claude and you get of a failed build's log (plan DO17). GitHub's runner marks its errors as Azure DevOps' does.

import { stripVTControlCharacters } from "node:util";

/** What Claude and you get of a log: lines before the first error, lines after the last one, and at most so much. */
const BEFORE = 40;
const AFTER = 5;
const MOST_LINES = 200;
const MOST_CHARS = 20_000;

/** The log around its errors, without colours and the time each line starts with; `cut` when that isn't all of it. */
export function aroundFailure(log: string): { log: string; cut: boolean } {
  const lines = stripVTControlCharacters(log)
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/)
    .map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ""));
  const isError = (l: string) => l.startsWith("##[error]");
  const marked = lines.findIndex(isError);
  // Without a marked error the end says most.
  const first = marked === -1 ? lines.length : marked;
  const to = Math.min(lines.findLastIndex(isError) + 1 + AFTER, first + MOST_LINES - BEFORE);
  const lead = lines.slice(Math.max(0, first - BEFORE), first).join("\n");
  const rest = lines.slice(first, to).join("\n");
  // Long lines before the errors must not push them out.
  const kept = [lead.slice(-MOST_CHARS / 2), rest.slice(0, MOST_CHARS / 2)].filter((part) => part !== "").join("\n");
  return { log: kept, cut: kept.length < lines.join("\n").length };
}

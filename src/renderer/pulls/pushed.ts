import type { PullIteration, PushRange, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";

/** What was pushed since you last looked at the pull request; `head` is the latest push's commit. */
export type Pushed = { range: PushRange; head: string; title: string; paths: ReadonlySet<string> };

/** "Anna L. pushed 2 commits since you looked", or without a name when several people pushed. */
function titleOf(since: PullIteration[]): string {
  const commits = since.reduce((n, p) => n + p.commits.length, 0);
  const what = commits === 1 ? "1 commit" : `${commits} commits`;
  const authors = new Set(since.map((p) => p.author));
  const [author] = authors;
  return `${authors.size === 1 ? `${author} pushed ${what}` : `${what} pushed`} since you looked`;
}

/**
 * The pushes after the one you last saw: the one your vote was on, or the one at `opened`, the head the review first
 * opened at in this window. Null when you have seen the latest, or MoonVane doesn't know what you saw.
 */
export function pushedSince(pushes: PullIteration[], opened: string | null): Pushed | null {
  const latest = pushes.at(-1);
  const last = latest?.id ?? 0;
  const openedAt = pushes.find((p) => p.head === opened)?.id ?? 0;
  const from = Math.max(pushes.find((p) => p.reviewed)?.id ?? 0, openedAt === last ? 0 : openedAt);
  if (!latest || from === 0 || from === last) return null;
  const since = pushes.filter((p) => p.id > from);
  const paths = new Set(since.flatMap((p) => p.paths));
  return { range: { from, to: last }, head: latest.head, title: titleOf(since), paths };
}

/** The steps about a file that was pushed to: all that is known without the diff between the pushes. */
export const stepsInFiles = (steps: Step[], { paths }: Pushed): ReadonlySet<Step> =>
  new Set(steps.filter((s) => paths.has(s.path)));

/** Lines of a file as it is now: a step's, or those a suggested change asks for. */
type Lines = Pick<Step, "path" | "from" | "to">;

/** The steps whose own lines `since`, the diff from the push you saw to the one the steps were read at, changes. */
export const stepsInLines = <S extends Lines>(steps: S[], since: readonly FileDiff[]): ReadonlySet<S> =>
  new Set(steps.filter((s) => since.some((f) => f.path === s.path && changesLines(f, s))));

/**
 * Whether the diff adds a line among `from` to `to` of the file now, or cuts lines there or right beside them: what was
 * cut from a step's end is no longer inside it. Lines that only moved don't count.
 */
const changesLines = ({ binary, hunks }: FileDiff, step: Lines): boolean =>
  binary || hunks.some((h) => hunkChanges(h, step));

function hunkChanges({ newStart, newLines, lines }: FileDiff["hunks"][number], { from, to }: Lines): boolean {
  // The line of the file now that was read last, the one before the change being read, and how many more lines that
  // change removed than it put in their place.
  let last = newLines === 0 ? newStart : newStart - 1;
  let before = last;
  let cut = 0;
  const isCut = () => cut > 0 && before <= to && last >= from - 1;
  for (const l of lines) {
    if (l.kind === "context" && isCut()) return true;
    last = l.new ?? last;
    if (l.kind === "add" && last >= from && last <= to) return true;
    if (l.kind === "context") [before, cut] = [last, 0];
    else cut += l.kind === "del" ? 1 : -1;
  }
  return isCut();
}

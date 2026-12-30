// The lines of a pull request's diff around one of them, coloured as Files colours them: under a thread and a finding.

import type { FileDiff } from "@moonvane/core";
import type { ReactNode } from "react";
import { Code, DiffLine, numbersTo } from "../../ui/components/Diff.js";
import { useColours } from "../code/highlight.js";

/** `children` stand over the lines. */
export function LinesAt(props: {
  file: FileDiff | undefined;
  line: number | null;
  /** The line is one the pull request removes, so its number is the old side's. */
  removed: boolean;
  /** How many lines show on each side of it. */
  reach: number;
  children?: ReactNode;
  /** What stands there when the diff doesn't show the line. */
  otherwise?: ReactNode;
}) {
  const { file, line, removed, reach, children, otherwise = null } = props;
  // From the hunks, as the whole file isn't read here.
  const colours = useColours(file ?? null, null);
  const numberOf = (l: { old?: number; new?: number }) => (removed ? l.old : l.new);
  const around =
    file === undefined || line === null
      ? []
      : file.hunks
          .flatMap((h) => h.lines)
          .filter((l) => Math.abs((numberOf(l) ?? Number.POSITIVE_INFINITY) - line) <= reach);
  if (around.length === 0) return otherwise;
  return (
    <div
      className="kd-threads-lines"
      style={numbersTo(Math.max(...around.map((l) => Math.max(l.old ?? 0, l.new ?? 0))))}
    >
      {children}
      {colours.error && (
        <p className="kd-review-error" role="alert">
          {colours.error}
        </p>
      )}
      {around.map((l) => (
        <div key={`${l.old} ${l.new}`} data-here={numberOf(l) === line || undefined}>
          <DiffLine
            kind={l.kind === "context" ? "ctx" : l.kind}
            oldNo={l.old}
            newNo={l.new}
            wholeFile={file?.status === "added"}
          >
            {colours.tokensOf(l).map((t, j) =>
              t.role ? (
                // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
                <Code key={j} kind={t.role}>
                  {t.text}
                </Code>
              ) : (
                t.text
              ),
            )}
          </DiffLine>
        </div>
      ))}
    </div>
  );
}

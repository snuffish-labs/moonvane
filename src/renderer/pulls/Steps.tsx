import type { Remark, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Code, DiffLine } from "../../ui/components/Diff.js";
import { gapLines, gapsOf } from "../review/gaps.js";
import { useColours } from "../review/highlight.js";
import { Drafts, type FileComments, hangOf } from "../review/ReviewView.js";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What to look at in a step, in words and as bars: three for a likely bug, two for a question. */
function RemarkMark({ kind }: { kind: Remark["kind"] }) {
  const bars = kind === "bug" ? 3 : 2;
  return (
    <span className="kd-tour-mark" data-kind={kind}>
      <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <rect key={i} x={0.5 + i * 4} y={8 - i * 3.5} width={3} height={3.5 + i * 3.5} rx={1} data-on={i < bars} />
        ))}
      </svg>
      {kind === "bug" ? "likely bug" : "worth asking"}
    </span>
  );
}

/** The steps in order, each with its file and what to look at; the open one is current. */
export function StepList(props: { steps: Step[]; at: number; files: FileDiff[]; onAt: (at: number) => void }) {
  const { steps, at, files, onAt } = props;
  const rest = files.filter((f) => !steps.some((s) => s.path === f.path)).length;
  return (
    <nav className="kd-tour-steps" aria-label="Steps">
      <h3 className="kd-pulls-caps">{steps.length === 1 ? "1 step" : `${steps.length} steps`}</h3>
      <ol>
        {steps.map((s, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: one read's steps, never reordered; two can share a title.
          <li key={i}>
            <button
              type="button"
              className="kd-tour-pick"
              aria-current={i === at ? "step" : undefined}
              onClick={() => onAt(i)}
            >
              <span className="kd-tour-no">{i + 1}</span>
              <span className="kd-tour-name">
                <b>{s.title}</b>
                <code>{nameOf(s.path)}</code>
                {s.remark && <RemarkMark kind={s.remark.kind} />}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {rest > 0 && (
        <p className="kd-threads-meta">
          {rest === 1 ? "1 more file isn't in these steps." : `${rest} more files aren't in these steps.`}
        </p>
      )}
    </nav>
  );
}

/** The open step: what happens, the real lines with Claude's notes under them, and what to look at. */
export function StepView(props: {
  step: Step;
  no: number;
  /** The step's file; undefined while the diff is read, and when the pushes compared leave it out. */
  file: FileDiff | undefined;
  /** The file's lines now, by blob id, for lines the diff leaves out. */
  lines: (blob: string) => Promise<string[]>;
  comments: FileComments;
  mac: boolean;
}) {
  const { step, no, file, lines, comments, mac } = props;
  return (
    <article className="kd-tour" aria-label={`Step ${no}`}>
      <h3 className="kd-tour-title">
        <span className="kd-tour-no">{no}</span>
        {step.title}
      </h3>
      <p className="kd-tour-text">{step.text}</p>
      {file && <StepCode step={step} file={file} lines={lines} comments={comments} mac={mac} />}
      {step.remark && (
        <div className="kd-tour-remark" data-kind={step.remark.kind}>
          <RemarkMark kind={step.remark.kind} />
          <p>{step.remark.text}</p>
        </div>
      )}
    </article>
  );
}

/** Back and Next with their keys, Next saying where it goes, and the way to the step's lines in Files. */
export function StepFoot(props: { steps: Step[]; at: number; onAt: (at: number) => void; onOpen: () => void }) {
  const { steps, at, onAt, onOpen } = props;
  const next = steps[at + 1];
  return (
    <div className="kd-tour-foot">
      {at > 0 && (
        <Button variant="secondary" kbd="K" onClick={() => onAt(at - 1)}>
          Back
        </Button>
      )}
      {next && (
        <Button variant="secondary" kbd="J" onClick={() => onAt(at + 1)}>
          Next: {next.title}
        </Button>
      )}
      <Button variant="quiet" kbd="↵" onClick={onOpen}>
        Open in Files
      </Button>
    </div>
  );
}

/**
 * The diff's lines for `from` to `to` of the file now, with the lines removed among them and just before them. Lines
 * between hunks come from the `whole` file; `missing` says some are needed.
 */
function rowsOf(step: Step, file: FileDiff, whole: string[] | null): { rows: Line[]; missing: boolean } {
  const gaps = gapsOf(file);
  const between = (hunk: number) =>
    whole ? gaps.filter((g) => g.before === hunk).flatMap((g) => gapLines(g, whole)) : [];
  const all = [...file.hunks.flatMap((h, i) => [...between(i), ...h.lines]), ...between(file.hunks.length)];
  const inStep = (l: Line) => l.new !== undefined && l.new >= step.from && l.new <= step.to;
  let first = all.findIndex(inStep);
  const last = all.findLastIndex(inStep);
  while (first > 0 && all[first - 1]?.kind === "del") first--;
  const missing = gaps.some((g) => g.from <= step.to && (g.to === null || g.to >= step.from));
  return { rows: first === -1 ? [] : all.slice(first, last + 1), missing };
}

function StepCode(
  props: Pick<Parameters<typeof StepView>[0], "step" | "lines" | "comments" | "mac"> & { file: FileDiff },
) {
  const { step, file, lines, comments, mac } = props;
  const [whole, setWhole] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { rows, missing } = useMemo(() => rowsOf(step, file, whole), [step, file, whole]);
  const waits = missing && whole === null && error === null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `lines` is new on every draw; the blob says what it reads.
  useEffect(() => {
    if (!missing || file.blob === null) return;
    let live = true;
    lines(file.blob).then(
      (read) => live && setWhole(read),
      (err: unknown) => live && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
  }, [missing, file.blob]);
  const colours = useColours(file, whole);
  // The lines a comment on the step covers: those of the file now, which a step can end past.
  const from = rows.find((l) => l.new !== undefined)?.new;
  const to = rows.findLast((l) => l.new !== undefined)?.new;
  const { writing } = comments;
  const picked =
    writing && rows.filter((l) => l.new && l.new >= writing.line && l.new <= (writing.end ?? writing.line));
  return (
    <div className="kd-tour-code">
      <header className="kd-tour-file">
        <code>{file.path}</code>
        {from !== undefined && to !== undefined && !waits && (
          <Button
            variant="quiet"
            kbd="C"
            onClick={() =>
              comments.onWrite({ path: file.path, line: from, ...(to > from && { end: to }), removed: false })
            }
          >
            Comment
          </Button>
        )}
      </header>
      {[error && `Couldn't read ${file.path}: ${error}`, colours.error].map(
        (e) =>
          e && (
            <p key={e} className="kd-review-error" role="alert">
              {e}
            </p>
          ),
      )}
      {waits && <p className="kd-pulls-note">Reading the lines…</p>}
      {!waits && !error && rows.length === 0 && (
        <p className="kd-pulls-note">
          Lines {step.from} to {step.to} aren't in this file.
        </p>
      )}
      {!waits &&
        rows.map((l) => (
          <div key={`${l.kind} ${l.new ?? l.old}`} style={{ "--hang": hangOf(l.text) } as CSSProperties}>
            <DiffLine
              kind={l.kind === "context" ? "ctx" : l.kind}
              oldNo={l.kind === "del" ? l.old : undefined}
              newNo={l.new}
            >
              {colours.tokensOf(l).map((t, i) =>
                t.role ? (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
                  <Code key={i} kind={t.role}>
                    {t.text}
                  </Code>
                ) : (
                  t.text
                ),
              )}
            </DiffLine>
            {step.notes
              .filter((n) => n.line === l.new)
              .map((n) => (
                <p key={n.text} className="kd-tour-note">
                  {n.text}
                </p>
              ))}
            <Drafts
              comments={comments}
              spot={{ path: file.path, line: l.new ?? l.old ?? 0, removed: l.kind === "del" }}
              picked={picked && picked.map((p) => p.text)}
              mac={mac}
            />
          </div>
        ))}
    </div>
  );
}

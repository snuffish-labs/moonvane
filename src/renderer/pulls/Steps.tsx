import type { Remark, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import { type CSSProperties, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Code, DiffLine, numbersTo } from "../../ui/components/Diff.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { errorText } from "../error-text.js";
import { CodeLooks } from "../review/code-look.js";
import { Drafts, type FileComments } from "../review/Drafts.js";
import { hangOf } from "../review/FileDiffView.js";
import { gapLines, gapsOf } from "../review/gaps.js";
import { useColours } from "../review/highlight.js";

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

/** Whether you viewed the step's file, or it changed since you looked; nothing otherwise. */
export type Stand = "read" | "changed" | null;

function StandMark({ stand }: { stand: Stand }) {
  if (stand === null) return null;
  return (
    <span className="kd-tour-mark" data-kind={stand}>
      {stand === "read" ? <StatusRing state="done" size={12} /> : <span className="kd-tour-dot" aria-hidden="true" />}
      {stand === "read" ? "read" : "changed since you looked"}
    </span>
  );
}

/** The files no step is about, so nobody takes the walkthrough for the whole change. */
export function Rest({ steps, files }: { steps: Step[]; files: FileDiff[] }) {
  const rest = files.filter((f) => !steps.some((s) => s.path === f.path)).length;
  if (rest === 0) return null;
  return (
    <p className="kd-threads-meta">
      {rest === 1 ? "1 more file isn't in these steps." : `${rest} more files aren't in these steps.`}
    </p>
  );
}

const StepRemark = ({ remark }: { remark: Remark }) => (
  <div className="kd-tour-remark" data-kind={remark.kind}>
    <RemarkMark kind={remark.kind} />
    <p>{remark.text}</p>
  </div>
);

/** A step as a part of the page: what happens, the real lines with Claude's notes under them, and what to look at. */
function StepView(props: {
  step: Step;
  no: number;
  of: number;
  /** Whether the keys act on this one. */
  current: boolean;
  /** Whether a step that is current from the start comes into view. */
  arrives: boolean;
  stand: Stand;
  /** The step's file; undefined while the diff is read, and when the pushes compared leave it out. */
  file: FileDiff | undefined;
  /** The file's lines now, by blob id, for lines the diff leaves out. */
  lines: (blob: string) => Promise<string[]>;
  comments: FileComments;
  mac: boolean;
  onPick: () => void;
  onOpen: () => void;
}) {
  const { step, no, of, current, arrives, stand, file, lines, comments, mac, onPick, onOpen } = props;
  const article = useRef<HTMLElement>(null);
  const shows = useRef(arrives);
  useEffect(() => {
    if (current && shows.current) article.current?.scrollIntoView?.({ block: "nearest" });
    shows.current = true;
  }, [current]);
  return (
    <article ref={article} className="kd-overview-part" aria-label={`Step ${no}`} data-current={current || undefined}>
      <h3 className="kd-pulls-caps">
        Step {no} of {of}
      </h3>
      <div className="kd-tour">
        <h4 className="kd-tour-title">
          <button type="button" aria-current={current ? "step" : undefined} onClick={onPick}>
            {step.title}
          </button>
        </h4>
        <StandMark stand={stand} />
        <p className="kd-tour-text">{step.text}</p>
        {file && <StepCode {...{ step, file, lines, comments, mac }} among={{ current, onPick, onOpen }} />}
        {step.remark && <StepRemark remark={step.remark} />}
      </div>
    </article>
  );
}

/** Every step, open, one under the other, or in columns where there is room. The keys act on the current one. */
export function StepParts(props: {
  steps: Step[];
  at: number;
  /** Whether the step the page opens on comes into view. */
  arrives: boolean;
  files: FileDiff[];
  lines: (blob: string) => Promise<string[]>;
  commentsOn: (path: string) => FileComments;
  mac: boolean;
  standOf: (step: Step) => Stand;
  onAt: (at: number) => void;
  onOpen: (step: Step) => void;
}) {
  const { steps, at, arrives, files, lines, commentsOn, mac, standOf, onAt, onOpen } = props;
  return (
    <div className="kd-tour-parts">
      {steps.map((s, i) => {
        const comments = commentsOn(s.path);
        return (
          <StepView
            // biome-ignore lint/suspicious/noArrayIndexKey: one read's steps, never reordered; two can share a title.
            key={i}
            step={s}
            no={i + 1}
            of={steps.length}
            current={i === at}
            arrives={arrives}
            stand={standOf(s)}
            file={files.find((f) => f.path === s.path)}
            lines={lines}
            // Two steps can end on the same line: only the current one holds the box.
            comments={i === at ? comments : { ...comments, writing: null }}
            mac={mac}
            onPick={() => onAt(i)}
            onOpen={() => onOpen(s)}
          />
        );
      })}
    </div>
  );
}

/** Every step under the one before it, to read beside the list: its title, its lines and what to look at. */
export function StepStory(props: {
  steps: Step[];
  /** Null while they are read. */
  files: FileDiff[] | null;
  /** Why they couldn't be. */
  error: string | null;
  lines: (blob: string) => Promise<string[]>;
  mac: boolean;
}) {
  const { steps, files, error, lines, mac } = props;
  return (
    <>
      {error && (
        <p className="kd-review-error" role="alert">
          Couldn't read the changes: {error}
        </p>
      )}
      <ol className="kd-tour-story" aria-label="Steps">
        {steps.map((step, i) => {
          const file = files?.find((f) => f.path === step.path);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: one read's steps, never reordered; two can share a title.
            <li key={i}>
              <span className="kd-tour-no">{i + 1}</span>
              <div className="kd-tour">
                <b>{step.title}</b>
                {file ? (
                  <StepCode {...{ step, file, lines, mac }} comments={null} among={undefined} />
                ) : (
                  <code className="kd-tour-path">{step.path}</code>
                )}
                {step.remark && <StepRemark remark={step.remark} />}
              </div>
            </li>
          );
        })}
      </ol>
      {files && <Rest steps={steps} files={files} />}
    </>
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
  props: Pick<Parameters<typeof StepView>[0], "step" | "lines" | "mac"> & {
    file: FileDiff;
    /** On the Overview: whether the keys act on this step, how to pick it, and its way to Files. */
    among: { current: boolean; onPick: () => void; onOpen: () => void } | undefined;
    /** Null where the lines are only read, beside the list. */
    comments: FileComments | null;
  },
) {
  const { step, file, lines, comments, mac, among } = props;
  const { tabWidth } = useContext(CodeLooks);
  // Only the step the keys act on shows them.
  const key = (k: string) => (among && !among.current ? {} : { kbd: k });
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
      (err: unknown) => live && setError(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [missing, file.blob]);
  const colours = useColours(file, whole);
  // The lines a comment on the step covers: those of the file now, which a step can end past.
  const from = rows.find((l) => l.new !== undefined)?.new;
  const to = rows.findLast((l) => l.new !== undefined)?.new;
  const writing = comments?.writing ?? null;
  const picked =
    writing && rows.filter((l) => l.new && l.new >= writing.line && l.new <= (writing.end ?? writing.line));
  return (
    <div className="kd-tour-code" style={numbersTo(Math.max(0, ...rows.map((l) => l.new ?? l.old ?? 0)))}>
      <header className="kd-tour-file">
        <code>{file.path}</code>
        {comments && from !== undefined && to !== undefined && !waits && (
          <Button
            variant="quiet"
            {...key("C")}
            onClick={() => {
              among?.onPick();
              comments.onWrite({ path: file.path, line: from, ...(to > from && { end: to }), removed: false });
            }}
          >
            Comment
          </Button>
        )}
        {among && (
          <Button variant="quiet" {...key("↵")} onClick={among.onOpen}>
            Open in Files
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
          <div key={`${l.kind} ${l.new ?? l.old}`} style={{ "--hang": hangOf(l.text, tabWidth) } as CSSProperties}>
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
            {comments && (
              <Drafts
                comments={comments}
                spot={{ path: file.path, line: l.new ?? l.old ?? 0, removed: l.kind === "del" }}
                picked={picked && picked.map((p) => p.text)}
                mac={mac}
                quoted
              />
            )}
          </div>
        ))}
    </div>
  );
}

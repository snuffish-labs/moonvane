import { Fragment, useContext, useState } from "react";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { Folded } from "../find/unfold.js";
import { AskedRows } from "./AskedRows.js";
import { FileRefButton, LinkErrors, ReplyMarkdown } from "./Markdown.js";
import { useArrival } from "./motion.js";
import type { Lines, Outcome } from "./outcome.js";
import { SurfaceLinksContext } from "./surface-links.js";
import type { ToolCall, ToolStatus } from "./turn.js";
import { type Group, type GroupKind, type Row, type Step, stepDetail, stepVerb } from "./turn-steps.js";

const STATUS_WORD: Record<ToolStatus, string> = {
  running: "running",
  done: "done",
  error: "failed",
  idle: "stopped",
  unfinished: "not finished",
};

/** A call's mark. Running shows the still Spark: the turn's Working, under your words, carries the one spinner. */
export function Mark({ status }: { status: ToolStatus }) {
  if (status === "running") return <Spark size={12} />;
  if (status === "idle" || status === "unfinished") return <StatusRing state="idle" size={12} />;
  return (
    <span className="kd-receipt-mark" data-status={status} aria-hidden="true">
      {status === "error" ? "✗" : "✓"}
    </span>
  );
}

/** Words that take the place of others as the turn goes on; keyed by what they say. */
export function Word({ status, children }: { status?: ToolStatus; children: string }) {
  const ref = useArrival<HTMLSpanElement>("word");
  return (
    <span ref={ref} data-status={status}>
      {children}
    </span>
  );
}

export function LineCounts({ lines }: { lines: Lines }) {
  return (
    <span className="kd-receipt-lines">
      {(lines.added > 0 || lines.removed === 0) && <span data-status="done">+{lines.added}</span>}
      {lines.removed > 0 && <span data-status="error">−{lines.removed}</span>}
    </span>
  );
}

/**
 * What a call came to: a file's lines, a test run's count, an exit code; else in words where it didn't end well. A
 * screen reader hears the rest too.
 */
export function Result({ status, word, lines, failed }: Outcome & { failed: number }) {
  const wentWell = status === "done" || status === "running";
  const shown = word || (wentWell ? "" : STATUS_WORD[status]);
  return (
    <>
      {failed > 0 && status !== "error" && <span data-status="error">{failed} failed</span>}
      {lines && <LineCounts lines={lines} />}
      {shown ? (
        <Word key={shown} status={status}>
          {shown}
        </Word>
      ) : (
        <span className="kd-sr-only">{STATUS_WORD[status]}</span>
      )}
    </>
  );
}

/** What a row is about: a button where it opens a file, or shows a surface that is still open. */
function RowLabel({ row }: { row: Row }) {
  const links = useContext(SurfaceLinksContext);
  const { path, surface, label } = row;
  if (path) return <FileRefButton path={path}>{label}</FileRefButton>;
  if (!links || !surface || !links.open.has(surface)) return label;
  return (
    <button type="button" className="kd-file-link" aria-label={`Show ${label}`} onClick={() => links.show(surface)}>
      {label}
    </button>
  );
}

/** A row's mark, name and result. */
export function RowCells({ row, marked }: { row: Row; marked: boolean }) {
  return (
    <>
      {marked && <Mark status={row.status} />}
      <span className="kd-receipt-label" title={row.label}>
        <RowLabel row={row} />
      </span>
      <Result status={row.status} word={row.word} lines={row.lines} failed={row.failed} />
    </>
  );
}

function GroupRow({ row, marked }: { row: Row; marked: boolean }) {
  const ref = useArrival<HTMLLIElement>("step");
  return (
    <li ref={ref} className="kd-receipt-row">
      <RowCells row={row} marked={marked} />
    </li>
  );
}

export function More({ n, onOpen }: { n: number; onOpen: () => void }) {
  return (
    <button type="button" className="kd-receipt-more" onClick={onOpen}>
      {n} more
    </button>
  );
}

function GroupBox({ group: g, onMore }: { group: Group; onMore: () => void }) {
  const ref = useArrival<HTMLElement>("step");
  return (
    <section ref={ref} className="kd-receipt-group" data-kind={g.kind}>
      <h4 className="kd-receipt-head">
        <Word key={g.head}>{g.head}</Word>
        {g.aside && <span className="kd-receipt-aside">{g.aside}</span>}
        {g.lines && (
          <span className="kd-receipt-aside">
            <LineCounts lines={g.lines} />
          </span>
        )}
      </h4>
      <LinkErrors>
        {g.names && <p className="kd-receipt-names">{g.names}</p>}
        {g.kind === "asked" ? (
          <AskedRows rows={g.rows} onMore={onMore} />
        ) : (
          g.rows.length > 0 && (
            <ul>
              {g.rows.map((row) => (
                <GroupRow key={row.key} row={row} marked={g.kind !== "changed" || row.status !== "done"} />
              ))}
            </ul>
          )
        )}
      </LinkErrors>
      {g.more > 0 && <More n={g.more} onOpen={onMore} />}
    </section>
  );
}

/** What the turn did, on top of Claude's answer: what it changed, ran, asked and read. */
export function Receipt({
  groups,
  live,
  onMore,
}: {
  groups: Group[];
  live: boolean;
  onMore: (kind: GroupKind) => void;
}) {
  return (
    <div className="kd-receipt" data-live={live || undefined}>
      <div className="kd-receipt-groups">
        {groups.map((g) => (
          <GroupBox key={g.kind} group={g} onMore={() => onMore(g.kind)} />
        ))}
      </div>
    </div>
  );
}

function StepRow({ step, outcome }: { step: Step; outcome: (call: ToolCall) => Outcome }) {
  if (step.kind !== "call") {
    const thought = step.kind === "thinking";
    return (
      <li className="kd-step" data-kind={step.kind}>
        <strong>{thought ? "Thought" : "Said"}</strong>
        {thought ? <p>{step.text}</p> : <ReplyMarkdown source={step.text} />}
      </li>
    );
  }
  const now = outcome(step.call);
  return (
    <li className="kd-step">
      <Mark status={now.status} />
      <span className="kd-step-verb">{stepVerb(step.call, now.status)}</span>
      <span className="kd-step-detail">{stepDetail(step.call)}</span>
      <Result {...now} failed={0} />
    </li>
  );
}

/**
 * Opens every step of the turn: each call, thought and remark, in the order they happened. ⌘F in the chat finds in them
 * too, and lists them here at a match, where they stay until they are folded.
 */
export function Steps({
  steps,
  outcome,
  onOpen,
}: {
  steps: Step[];
  outcome: (call: ToolCall) => Outcome;
  onOpen: () => void;
}) {
  const [listed, setListed] = useState(false);
  const n = steps.length;
  const label = n === 1 ? "Show the step" : `All ${n} steps, in order`;
  const fold = n === 1 ? "Fold the step" : `Fold the ${n} steps`;
  return (
    <Fragment>
      <button type="button" className="kd-steps-toggle" onClick={() => (listed ? setListed(false) : onOpen())}>
        {listed ? fold : label}
      </button>
      <Folded open={listed} onUnfold={() => setListed(true)}>
        {() => (
          <ol className="kd-steps">
            {steps.map((step) => (
              <StepRow key={step.key} step={step} outcome={outcome} />
            ))}
          </ol>
        )}
      </Folded>
    </Fragment>
  );
}

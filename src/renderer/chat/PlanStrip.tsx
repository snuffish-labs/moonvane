// The plan strip over the session view (board I · 1 A phase ends, plan HO1b): how full the session's context is, with a
// tick where Claude Code compacts on its own, and what fills it on a click (board CX-open); for a session that runs a
// plan's phase, where it is in the plan (HO2b, board I-Plan); and Open PR while its pushed branch has no pull request
// (board OP-strip).

import type { UsageInfo } from "@moonvane/core/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { type CSSProperties, Suspense, useState } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import type { SessionPullTarget } from "../../main/pulls/session-pull.js";
import { BranchIcon } from "../../ui/components/BranchIcon.js";
import { Button } from "../../ui/components/Button.js";
import { PlanIcon } from "../../ui/components/PlanIcon.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { ErrorBoundary } from "../ErrorBoundary.js";
import { lazyView } from "../lazy-view.js";

const ContextDetails = lazyView(async () => (await import("./ContextDetails.js")).ContextDetails);

/** "612k": tokens in thousands, as the board writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/**
 * The plan strip, named Plan as the board's is: where the session is in its plan when it runs one, and the
 * context meter once the session has read it.
 */
export function PlanStrip(props: {
  plan: PlanView | null;
  context: UsageInfo["context"] | undefined;
  /** In a plan session, Settings' Suggest a handoff at: past it the meter turns peach (HO4c); null outside a plan. */
  warnAt: number | null;
  /** Whether the Plan pane shows, which the plan's button toggles. */
  pane: boolean;
  onPane: () => void;
  /** While the session starts, the strip lies under the starting state's scrim and takes no clicks or focus. */
  starting: boolean;
  /** True while Claude is paused in PreCompact waiting for Hand off or Compact (PL12). */
  pausedCompact?: boolean;
  /** The session's pushed branch, while it has no pull request yet. */
  pull: SessionPullTarget | null;
  onOpenPull: () => void;
  /** Whether the session runs, so it can compact or say again what fills its context. */
  live: boolean;
  /** Sends /compact, as the session menu does. */
  onCompact: () => void;
  onReadAgain: () => void;
}) {
  return (
    <section aria-label="Plan" className="kd-plan-strip" inert={props.starting}>
      {props.plan && (
        <Where plan={props.plan} pane={props.pane} onPane={props.onPane} pausedCompact={props.pausedCompact === true} />
      )}
      {props.pull && <NoPullYet pull={props.pull} inPlan={props.plan !== null} onOpen={props.onOpenPull} />}
      {props.context && <ContextMeter {...props} context={props.context} />}
    </section>
  );
}

/** A longer plan has no rings on the strip: they would leave no room for the words, which say the same. */
const MOST_RINGS = 12;

/**
 * Where the session is in its plan, in one button that shows or hides the Plan pane, which lists the phases: the plan's
 * name, a ring per phase with this session's outlined, and `Phase 2/5 · Payment service`.
 */
function Where({
  plan,
  pane,
  onPane,
  pausedCompact,
}: {
  plan: PlanView;
  pane: boolean;
  onPane: () => void;
  pausedCompact: boolean;
}) {
  const { phases, current } = plan;
  const name = phases.find((p) => p.number === current)?.name;
  const at = `Phase ${current}${phases.length > 0 ? `/${phases.length}` : ""}${name ? ` · ${name}` : ""}`;
  const called = plan.title ?? plan.file;
  return (
    <>
      <button
        type="button"
        className="kd-plan-where"
        aria-pressed={pane}
        title={`${pane ? "Hide" : "Show"} the plan: ${called}, ${at}`}
        onClick={onPane}
      >
        <PlanIcon />
        <span className="kd-plan-name">{called}</span>{" "}
        {phases.length <= MOST_RINGS && (
          <span className="kd-plan-rings" aria-hidden="true">
            {phases.map((p) => (
              <span key={p.number} className="kd-plan-ring" data-current={p.number === current || undefined}>
                <StatusRing state={p.done ? "done" : "idle"} size={14} />
              </span>
            ))}
          </span>
        )}
        <span className="kd-plan-at">{at}</span>
      </button>
      {pausedCompact && (
        <span className="kd-plan-holding" role="status" title="Paused before compact">
          Paused before compact
        </span>
      )}
      {!pausedCompact && plan.holdingHandoff === "queued" && (
        <span className="kd-plan-holding" role="status" title="Handoff waits for queued message">
          Handoff waits for queued message
        </span>
      )}
      {plan.error && (
        <span className="kd-plan-error" title={plan.error}>
          Can't read the plan: {plan.error}
        </span>
      )}
      <span className="kd-plan-gap" />
    </>
  );
}

/** The pushed branch and Open PR. In a plan it is only the branch's name, so where the session is keeps its room. */
function NoPullYet({ pull, inPlan, onOpen }: { pull: SessionPullTarget; inPlan: boolean; onOpen: () => void }) {
  const { source, target, commits } = pull;
  const pushed = `${commits} ${commits === 1 ? "commit" : "commits"} pushed`;
  return (
    <div className="kd-strip-pull">
      <BranchIcon />
      <span className="kd-strip-pull-words" title={`${source} into ${target} · ${pushed}`}>
        <b>{source}</b>
        {!inPlan && (
          <span className="kd-strip-pull-more">
            {" "}
            into <b>{target}</b> · {pushed}
          </span>
        )}
      </span>
      <Button variant="primary" onClick={onOpen}>
        Open PR
      </Button>
    </div>
  );
}

/** The meter, which opens what fills the context (board CX-open). */
function ContextMeter({
  context,
  warnAt,
  live,
  onCompact,
  onReadAgain,
}: {
  context: NonNullable<UsageInfo["context"]>;
  warnAt: number | null;
  live: boolean;
  onCompact: () => void;
  onReadAgain: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Rounded as the status bar's `ctx 61%` is, so the two never disagree.
  const used = Math.round(context.percent);
  const past = warnAt !== null && used >= warnAt;
  const tick = context.autoCompact === null ? null : Math.round((context.autoCompact / context.max) * 100);
  const says = [
    past ? `Past ${warnAt}%, a good time to hand off` : "",
    tick === null ? "" : `Claude Code compacts at ${tick}%`,
  ].filter(Boolean);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* The title says what the bar's colour and tick mean, to a pointer and to a screen reader. */}
      <PopoverTrigger className="kd-context" title={says.join("; ") || undefined}>
        <span className="kd-context-name">Context</span>{" "}
        <span className="kd-context-figure">
          {thousands(context.tokens)} · {used}%
        </span>
        {/* A styled bar rather than <meter>, which can't hold the tick; as the footer's usage bars are. */}
        <span
          className="kd-context-bar"
          data-past={past || undefined}
          style={{ "--used": `${used}%` } as CSSProperties}
          aria-hidden="true"
        >
          {tick !== null && <span className="kd-context-tick" style={{ left: `${tick}%` }} />}
        </span>
      </PopoverTrigger>
      <PopoverContent className="kd-context-pop" side="bottom" align="end" sideOffset={4}>
        <PopoverTitle className="kd-context-title">What fills the context</PopoverTitle>
        <ErrorBoundary view="The list">
          <Suspense fallback={null}>
            <ContextDetails
              {...{ context, live, onReadAgain }}
              onCompact={() => {
                setOpen(false);
                onCompact();
              }}
            />
          </Suspense>
        </ErrorBoundary>
      </PopoverContent>
    </Popover>
  );
}

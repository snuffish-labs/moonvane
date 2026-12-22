// The plan strip over the session view (board I · 1 A phase ends, plan HO1b): how full the session's context is, with a
// tick where Claude Code compacts on its own, and Hand off (⇧⌘H, HO1c); for a session that runs a plan's phase, the plan
// file and a chip per phase (HO2b).

import type { UsageInfo } from "@moonvane/core/protocol";
import type { CSSProperties } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { modKey } from "../keys.js";

/** "612k": tokens in thousands, as the board writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/**
 * The plan strip, named Plan as the board's is: the session's plan and its phases when it runs one, the context meter
 * once the session has read it, and Hand off.
 */
export function PlanStrip(props: {
  mac: boolean;
  plan: PlanView | null;
  context: UsageInfo["context"] | undefined;
  /** In a plan session, Settings' Suggest a handoff at: past it the meter turns peach (HO4c); null outside a plan. */
  warnAt: number | null;
  onHandOff: () => void;
  /** Whether the Plan pane shows, which the plan file's button toggles. */
  pane: boolean;
  onPane: () => void;
  /** While the session starts, the strip lies under the starting state's scrim and takes no clicks or focus. */
  starting: boolean;
}) {
  return (
    <section aria-label="Plan" className="kd-plan-strip" inert={props.starting}>
      {props.plan && <Phases plan={props.plan} pane={props.pane} onPane={props.onPane} />}
      {props.context && <ContextMeter context={props.context} warnAt={props.warnAt} />}
      <Button variant="secondary" kbd={modKey(props.mac, "H", true)} onClick={props.onHandOff}>
        Hand off
      </Button>
    </section>
  );
}

const LinkIcon = () => (
  <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-plan-icon">
    <circle cx="3.5" cy="8" r="2" />
    <circle cx="12.5" cy="8" r="2" />
    <path d="M5.5 8h5" />
  </svg>
);

/** "PLAN docs/plan.md", which shows or hides the Plan pane, and a chip per phase: done ones ticked, this session's outlined. */
function Phases({ plan, pane, onPane }: { plan: PlanView; pane: boolean; onPane: () => void }) {
  return (
    <>
      <button
        type="button"
        className="kd-plan-file"
        aria-pressed={pane}
        title={pane ? "Hide the Plan pane" : "Show the Plan pane"}
        onClick={onPane}
      >
        <LinkIcon />
        <span className="kd-plan-caps">Plan</span> <span className="kd-plan-path">{plan.file}</span>
      </button>
      {plan.error && (
        <span className="kd-plan-error" title={plan.error}>
          Can't read the plan: {plan.error}
        </span>
      )}
      <ol className="kd-plan-phases" aria-label="Phases">
        {plan.phases.map((p) => (
          <li
            key={p.number}
            className="kd-plan-phase"
            data-done={p.done || undefined}
            aria-current={p.number === plan.current ? "step" : undefined}
          >
            <span className="kd-plan-phase-number">
              {p.done && (
                <>
                  <span aria-hidden="true">✓ </span>
                  <span className="kd-sr-only">done, </span>
                </>
              )}
              {p.number}
            </span>
            {p.name}
          </li>
        ))}
      </ol>
    </>
  );
}

function ContextMeter({ context, warnAt }: { context: NonNullable<UsageInfo["context"]>; warnAt: number | null }) {
  // Rounded as the status bar's `ctx 61%` is, so the two never disagree.
  const used = Math.round(context.percent);
  const past = warnAt !== null && used >= warnAt;
  const tick = context.autoCompact === null ? null : Math.round((context.autoCompact / context.max) * 100);
  const compacts = tick === null ? "" : `Claude Code compacts at ${tick}%`;
  // A styled bar rather than <meter>, which can't hold the tick; as the footer's usage bars are.
  const meter = {
    role: "meter",
    "aria-label": "Context used",
    "aria-valuemin": 0,
    "aria-valuemax": 100,
    "aria-valuenow": used,
    "aria-valuetext": [
      `${thousands(context.tokens)} tokens, ${used}%`,
      past ? `past ${warnAt}%, a good time to hand off` : "",
      compacts,
    ]
      .filter(Boolean)
      .join("; "),
  };
  return (
    <div className="kd-context">
      <span className="kd-context-name">Context</span>
      <span className="kd-context-figure">
        {thousands(context.tokens)} · {used}%
      </span>
      <span
        className="kd-context-bar"
        data-past={past || undefined}
        // Says what the tick marks to a pointer, as the meter's text does to a screen reader.
        title={compacts || undefined}
        style={{ "--used": `${used}%` } as CSSProperties}
        {...meter}
      >
        {tick !== null && <span className="kd-context-tick" style={{ left: `${tick}%` }} />}
      </span>
    </div>
  );
}

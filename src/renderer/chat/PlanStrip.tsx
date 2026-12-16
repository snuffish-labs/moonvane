// The plan strip over the session view (board I · 1 A phase ends, plan HO1b): how full the session's context is, with a
// tick where Claude Code compacts on its own, and Hand off (⇧⌘H, HO1c). A plan's phase chips join it in HO2b.

import type { UsageInfo } from "@kladler/core/protocol";
import type { CSSProperties } from "react";
import { Button } from "../../ui/components/Button.js";
import { modKey } from "../keys.js";

/** "612k": tokens in thousands, as the board writes them. */
const thousands = (tokens: number) => `${Math.round(tokens / 1000)}k`;

/** The plan strip, named Plan as the board's is: the context meter once the session has read it, and Hand off. */
export function PlanStrip(props: { mac: boolean; context: UsageInfo["context"] | undefined; onHandOff: () => void }) {
  return (
    <section aria-label="Plan" className="kd-plan-strip">
      {props.context && <ContextMeter context={props.context} />}
      <Button variant="secondary" kbd={modKey(props.mac, "H", true)} onClick={props.onHandOff}>
        Hand off
      </Button>
    </section>
  );
}

function ContextMeter({ context }: { context: NonNullable<UsageInfo["context"]> }) {
  // Rounded as the status bar's `ctx 61%` is, so the two never disagree.
  const used = Math.round(context.percent);
  const tick = context.autoCompact === null ? null : Math.round((context.autoCompact / context.max) * 100);
  const compacts = tick === null ? "" : `Claude Code compacts at ${tick}%`;
  // A styled bar rather than <meter>, which can't hold the tick; as the footer's usage bars are.
  const meter = {
    role: "meter",
    "aria-label": "Context used",
    "aria-valuemin": 0,
    "aria-valuemax": 100,
    "aria-valuenow": used,
    "aria-valuetext": [`${thousands(context.tokens)} tokens, ${used}%`, compacts].filter(Boolean).join("; "),
  };
  return (
    <div className="kd-context">
      <span className="kd-context-name">Context</span>
      <span className="kd-context-figure">
        {thousands(context.tokens)} · {used}%
      </span>
      <span
        className="kd-context-bar"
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

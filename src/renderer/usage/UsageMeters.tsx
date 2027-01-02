// The sidebar foot's usage meters and the popover they open (plan M2 "Cost and usage", the Usage and limits view): the
// plan's 5-hour and weekly windows with when they reset, and what each session has used.

import type { RateLimit, UsageInfo } from "@moonvane/core/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Suspense } from "react";
import type { DaySpend } from "../../main/sessions/spend.js";
import { planReading } from "../../shared/plan-window.js";
import { lazyView } from "../lazy-view.js";
import { meterStatus, PLAN_WINDOWS, percent } from "./usage.js";

/** One session's usage, named as its sidebar row is. */
export type SessionUsage = { id: string; name: string; usage: UsageInfo; rateLimits?: boolean };

/** One of the plan's windows as the foot and the popover show it. */
export type WindowMeter = (typeof PLAN_WINDOWS)[number] & {
  reading: RateLimit | null;
  status: RateLimit["status"] | undefined;
};

// Its use is what the foot shows; the rest loads as the popover first opens.
const UsageDetails = lazyView(async () => (await import("./UsageDetails.js")).UsageDetails);

type UsageMetersProps = {
  sessions: readonly SessionUsage[];
  now: number;
  /** The bridge's `moonvane.spendByDay`. */
  spendByDay: () => Promise<DaySpend[]>;
  /** The use, in percent, at which a meter turns amber; null warns only when the plan does. */
  warnAt: number | null;
  /** False when the active provider doesn't report subscription rate-limit windows. */
  rateLimits?: boolean;
};

export function UsageMeters({ sessions, now, spendByDay, warnAt, rateLimits = true }: UsageMetersProps) {
  const allHidden = sessions.length > 0 && sessions.every((s) => s.rateLimits === false);
  if (!rateLimits || allHidden) return null;
  const usages = sessions.filter((s) => s.rateLimits !== false).map((s) => s.usage);
  const windows: WindowMeter[] = PLAN_WINDOWS.map((w) => {
    const reading = planReading(usages, w.window, now);
    return { ...w, reading, status: meterStatus(reading, warnAt) };
  });
  return (
    <Popover>
      <PopoverTrigger className="kd-usage-trigger">
        <span className="kd-sr-only">Usage and limits:</span>
        {windows.map((w) => (
          <span key={w.window} className="kd-usage-chip" data-status={w.status}>
            <span className="kd-usage-name">{`${w.short} `}</span>
            {percent(w.reading)}
          </span>
        ))}
      </PopoverTrigger>
      <PopoverContent className="kd-usage" side="top" align="start" sideOffset={4}>
        <PopoverTitle className="kd-usage-title">Usage and limits</PopoverTitle>
        <Suspense fallback={null}>
          <UsageDetails {...{ windows, sessions, now, spendByDay, warnAt }} />
        </Suspense>
      </PopoverContent>
    </Popover>
  );
}

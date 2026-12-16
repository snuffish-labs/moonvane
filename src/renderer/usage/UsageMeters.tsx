// The footer's usage meters and the popover they open (plan M2 "Cost and usage", the Usage and limits view): the
// plan's 5-hour and weekly windows with when they reset, and what each session has used.

import type { RateLimit, UsageInfo } from "@kladler/core/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import type { CSSProperties } from "react";
import { PLAN_WINDOWS, planReading, resetsIn, tokenCount } from "./usage.js";

/** One session's usage, named as its sidebar row is. */
export type SessionUsage = { id: string; name: string; usage: UsageInfo };

const percent = (r: RateLimit | null) => (r?.utilization == null ? "—" : `${r.utilization}%`);

/** A window's bar; the status colours it once the plan warns or refuses. */
function Bar({ reading, label }: { reading: RateLimit | null; label?: string }) {
  const used = reading?.utilization ?? 0;
  const named = label
    ? { role: "meter", "aria-label": label, "aria-valuenow": used, "aria-valuemin": 0, "aria-valuemax": 100 }
    : { "aria-hidden": true };
  return (
    <span
      className="kd-usage-bar"
      data-status={reading?.status}
      style={{ "--used": `${used}%` } as CSSProperties}
      {...named}
    />
  );
}

export function UsageMeters({ sessions, now }: { sessions: readonly SessionUsage[]; now: number }) {
  const usages = sessions.map((s) => s.usage);
  const windows = PLAN_WINDOWS.map((w) => ({ ...w, reading: planReading(usages, w.window, now) }));
  const spent = sessions.filter((s) => s.usage.turns > 0).sort((a, b) => b.usage.costUsd - a.usage.costUsd);
  return (
    <Popover>
      <PopoverTrigger className="kd-usage-trigger">
        <span className="kd-sr-only">Usage and limits:</span>
        {windows.map((w) => (
          <span key={w.window} className="kd-usage-chip">
            {`${w.short} `}
            <Bar reading={w.reading} />
            {`${percent(w.reading)} `}
          </span>
        ))}
      </PopoverTrigger>
      <PopoverContent className="kd-usage" side="top" align="end" sideOffset={4}>
        <PopoverTitle className="kd-usage-title">Usage and limits</PopoverTitle>
        {windows.every((w) => w.reading === null) && (
          <p className="kd-usage-note">
            No plan limits reported yet. They show after a turn in a session signed in with a Claude plan.
          </p>
        )}
        {windows.map((w) => (
          <div key={w.window} className="kd-usage-window">
            <span>{w.label}</span>
            <span className="kd-usage-figure">{percent(w.reading)}</span>
            <Bar reading={w.reading} label={`${w.label} limit used`} />
            <span className="kd-usage-reset">
              {w.reading?.resetsAt == null ? "" : `Resets ${resetsIn(w.reading.resetsAt, now)}`}
            </span>
          </div>
        ))}
        <h3 className="kd-usage-caps">By session</h3>
        {spent.length === 0 && <p className="kd-usage-note">No turns yet.</p>}
        {spent.length > 0 && (
          <table className="kd-usage-sessions">
            <tbody>
              {spent.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.name}</th>
                  <td>{tokenCount(s.usage)} tokens</td>
                  <td>≈${s.usage.costUsd.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {spent.length > 0 && <p className="kd-usage-note">Costs are estimates at API prices, not a bill.</p>}
      </PopoverContent>
    </Popover>
  );
}

// The footer's usage meters and the popover they open (plan M2 "Cost and usage", the Usage and limits view): the
// plan's 5-hour and weekly windows with when they reset, and what each session has used.

import type { RateLimit, UsageInfo } from "@kladler/core/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { type CSSProperties, useEffect, useState } from "react";
import type { DaySpend } from "../../spend.js";
import { dayLabel, meterStatus, PLAN_WINDOWS, planReading, resetsIn, tokenCount } from "./usage.js";

/** One session's usage, named as its sidebar row is. */
export type SessionUsage = { id: string; name: string; usage: UsageInfo };

const percent = (r: RateLimit | null) => (r?.utilization == null ? "—" : `${r.utilization}%`);

/** A window's bar; the status colours it once the plan warns or refuses. */
function Bar({ reading, status, label }: { reading: RateLimit | null; status?: string | undefined; label?: string }) {
  const used = reading?.utilization ?? 0;
  const named = label
    ? { role: "meter", "aria-label": label, "aria-valuenow": used, "aria-valuemin": 0, "aria-valuemax": 100 }
    : { "aria-hidden": true };
  return (
    <span className="kd-usage-bar" data-status={status} style={{ "--used": `${used}%` } as CSSProperties} {...named} />
  );
}

/** The last week's spend by day, read from main each time the popover opens. */
function SpendByDay({ spendByDay, now }: { spendByDay: () => Promise<DaySpend[]>; now: number }) {
  const [days, setDays] = useState<DaySpend[] | { error: string } | null>(null);
  useEffect(() => {
    spendByDay().then(setDays, (err: unknown) =>
      setDays({ error: `Couldn't read the spend by day: ${err instanceof Error ? err.message : String(err)}` }),
    );
  }, [spendByDay]);
  if (days === null) return null;
  if ("error" in days)
    return (
      <p className="kd-usage-note" role="alert">
        {days.error}
      </p>
    );
  if (days.length === 0) return <p className="kd-usage-note">Nothing spent this week.</p>;
  return (
    <table className="kd-usage-sessions">
      <tbody>
        {days.map((d) => (
          <tr key={d.day}>
            <th scope="row">{dayLabel(d.day, now)}</th>
            <td>≈${d.usd.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type UsageMetersProps = {
  sessions: readonly SessionUsage[];
  now: number;
  /** The bridge's `kladler.spendByDay`. */
  spendByDay: () => Promise<DaySpend[]>;
  /** The use, in percent, at which a meter turns amber; null warns only when the plan does. */
  warnAt: number | null;
};

export function UsageMeters({ sessions, now, spendByDay, warnAt }: UsageMetersProps) {
  const usages = sessions.map((s) => s.usage);
  const windows = PLAN_WINDOWS.map((w) => {
    const reading = planReading(usages, w.window, now);
    return { ...w, reading, status: meterStatus(reading, warnAt) };
  });
  const spent = sessions.filter((s) => s.usage.turns > 0).sort((a, b) => b.usage.costUsd - a.usage.costUsd);
  return (
    <Popover>
      <PopoverTrigger className="kd-usage-trigger">
        <span className="kd-sr-only">Usage and limits:</span>
        {windows.map((w) => (
          <span key={w.window} className="kd-usage-chip">
            {`${w.short} `}
            <Bar reading={w.reading} status={w.status} />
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
            <Bar reading={w.reading} status={w.status} label={`${w.label} limit used`} />
            <span className="kd-usage-reset">
              {w.reading?.resetsAt == null ? "" : `Resets ${resetsIn(w.reading.resetsAt, now)}`}
            </span>
          </div>
        ))}
        <p className="kd-usage-note">
          {warnAt === null
            ? "Warns when your plan does. Set a level in Settings, Needs you & alerts."
            : `Warns at ${warnAt}%. Change it in Settings, Needs you & alerts.`}
        </p>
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
        <h3 className="kd-usage-caps">By day</h3>
        <SpendByDay spendByDay={spendByDay} now={now} />
        <p className="kd-usage-note">Costs are estimates at API prices, not a bill.</p>
      </PopoverContent>
    </Popover>
  );
}

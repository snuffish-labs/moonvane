// A newer build of MoonVane at the sidebar's foot (plan LD10): what is new in it, and where to get it. It loads once there
// is one.

import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import type { NewerBuild } from "../../shared/newer-build.js";
import { Button } from "../../ui/components/Button.js";
import "./newer-build.css";

/** A moment's day, as you'd say it: "today", "yesterday", "Sunday" within a week, else "12 December". */
function dayOf(at: Date, now: Date): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded: a day is 23 or 25 hours when the clocks change.
  const days = Math.round((midnight(now) - midnight(at)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return at.toLocaleDateString("en-GB", days < 7 ? { weekday: "long" } : { day: "numeric", month: "long" });
}

const timeOf = (at: Date) => at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** "Built today at 11:20. Yours is from Sunday." */
export function whenBuilt(build: NewerBuild, now: number): string {
  const [built, yours] = [new Date(build.builtAt), new Date(build.yoursAt)];
  const day = dayOf(built, new Date(now));
  const mine = dayOf(yours, new Date(now));
  const on = day === "today" || day === "yesterday" ? "" : "on ";
  return `Built ${on}${day} at ${timeOf(built)}. Yours is from ${mine}${mine === day ? ` at ${timeOf(yours)}` : ""}.`;
}

const counted = (n: number, more = "") => `${n} ${more}${n === 1 ? "change" : "changes"}`;

export function NewerBuildEntry(props: { build: NewerBuild; now: number; onNotThis: () => void }) {
  const { build, now, onNotThis } = props;
  const rest = build.changes - build.newest.length;
  return (
    <div className="kd-newer">
      <Popover>
        <PopoverTrigger className="kd-sidebar-entry">
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" fill="none" className="kd-sidebar-plus">
            <path d="M7 2v7M4 6.5 7 9.5l3-3M2.5 12h9" />
          </svg>
          <span className="kd-sidebar-words">
            <span className="kd-sidebar-entry-name">Newer build</span>
            <span className="kd-newer-count">{counted(build.changes)}</span>
          </span>
        </PopoverTrigger>
        <PopoverContent className="kd-newer-about" side="top" align="start" sideOffset={4}>
          <PopoverTitle className="kd-newer-title">A newer MoonVane</PopoverTitle>
          <p>{whenBuilt(build, now)}</p>
          <ul>
            {build.newest.map((title) => (
              <li key={title}>{title}</li>
            ))}
          </ul>
          {rest > 0 && <p>and {counted(rest, "more ")}</p>}
          <div className="kd-newer-ways">
            <a className="kd-button" data-variant="primary" href={build.url} target="_blank" rel="noreferrer">
              Get it ↗
            </a>
            <Button variant="quiet" onClick={onNotThis}>
              Not this one
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}

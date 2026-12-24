import { useEffect, useState } from "react";
import type { PhoneList, PhoneRow } from "../../shared/phone.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { clock } from "../clock.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** "now", "4 min", "2 h", "3 d". */
function lasted(ms: number): string {
  if (ms < MINUTE) return "now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} min`;
  return ms < 24 * HOUR ? `${Math.floor(ms / HOUR)} h` : `${Math.floor(ms / (24 * HOUR))} d`;
}

/** How long a row waits or works, else when something last happened in it. */
function when({ ring, at }: PhoneRow, now: number): string {
  if (at === null) return "";
  if (ring === "waiting" || ring === "working") return lasted(now - at);
  const { time, day } = clock(at, now);
  return day || time;
}

function Rows({ rows, now }: { rows: readonly PhoneRow[]; now: number }) {
  return (
    <ul className="kp-rows">
      {rows.map((row) => (
        <li key={row.id} className="kp-row">
          <StatusRing state={row.ring} size={14} />
          <span className="kp-text">
            <span className="kp-name">{row.name}</span>
            <span className="kp-line">{row.line}</span>
          </span>
          <span className="kp-at">{when(row, now)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Boards PH-list, PH-empty and PH-lost: `heardAt` is when MoonVane last sent the list, `lost` that it no longer does. */
export function ListPage({ list, heardAt, lost }: { list: PhoneList; heardAt: number; lost: boolean }) {
  const [now, setNow] = useState(heardAt);
  useEffect(() => {
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), MINUTE / 2);
    return () => clearInterval(tick);
  }, []);
  // The rows stay as they were when the computer was last heard from.
  const at = lost ? heardAt : Math.max(now, heardAt);
  const { time, day } = clock(heardAt, now);
  return (
    <main className="kp">
      <div className="kp-body">
        <h1>Needs you</h1>
        {lost ? (
          <p className="kp-lost" role="status">
            <b>
              Can't reach {list.computer} since {day ? `${time} ${day}` : time}.
            </b>{" "}
            It may be asleep, or Tailscale is off on this phone. This is what it said then.
          </p>
        ) : (
          <p className="kp-note">{list.computer} · heard from just now</p>
        )}
        {list.waiting.length > 0 ? (
          <Rows rows={list.waiting} now={at} />
        ) : (
          <p className="kp-rows kp-none">Nothing needs you.</p>
        )}
        {list.sessions.length > 0 && (
          <>
            <h2>Sessions</h2>
            <Rows rows={list.sessions} now={at} />
          </>
        )}
      </div>
    </main>
  );
}

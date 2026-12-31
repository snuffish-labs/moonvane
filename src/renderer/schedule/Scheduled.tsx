// The sidebar's Scheduled list (plan LD9, board New-session-when): the sessions that start by themselves, and when each
// is next. It loads once there is one.

import type { MouseEvent } from "react";
import { calledAfter, type Schedule, type Schedules } from "../../shared/schedule.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { PathLine, RailWord } from "../../ui/components/SessionRow.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { folderName, shortPath } from "../window/sessions.js";
import { howOften, saysNext, saysOpens, saysSkipped, timeOf } from "./words.js";
import "./schedule.css";

/** When it is next, what it waits for, or that it had only one time, which starts, couldn't or was skipped. */
function nextWords(schedule: Schedule, { limitOpens }: Schedules, now: number): string {
  const { next, error, skipped } = schedule;
  if (next === null) return error === undefined && !skipped ? "Starting" : "Won't run again";
  if (next > now) return saysNext(next, now);
  return limitOpens === undefined ? "Starting" : `Waits for the usage limit, opens ${saysOpens(limitOpens, now)}`;
}

/** A click opens the row's menu where you pointed, as a right-click does; Enter opens it at the row. */
function openMenu(e: MouseEvent<HTMLButtonElement>) {
  const row = e.currentTarget;
  const box = row.getBoundingClientRect();
  const pointed = e.detail > 0;
  row.dispatchEvent(
    new window.MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: pointed ? e.clientX : box.left,
      clientY: pointed ? e.clientY : box.bottom,
    }),
  );
}

export function Scheduled(props: {
  schedules: Schedules;
  now: number;
  onRun: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const { list, untilQuit, limitOpens } = props.schedules;
  return (
    <section className="kd-scheduled" aria-labelledby="kd-scheduled">
      <h2 id="kd-scheduled" className="kd-sidebar-caps">
        Scheduled
      </h2>
      {untilQuit && (
        <p className="kd-scheduled-says">These go when MoonVane quits. It can't keep them safe on this computer.</p>
      )}
      {list.map((s) => {
        const name = calledAfter(s.message);
        const waits = s.next !== null && s.next <= props.now && limitOpens !== undefined;
        const ring = s.error !== undefined ? "error" : waits ? "waiting" : "idle";
        return (
          <ContextMenu
            key={s.id}
            className="kd-workspace"
            top={{ kind: "header", ring, name, folder: folderName(s.folder) }}
            groups={[
              [{ label: "Run now", onSelect: () => props.onRun(s.id) }],
              [{ label: "Remove", destructive: true, onSelect: () => props.onRemove(s.id) }],
            ]}
          >
            <button type="button" className="kd-session" aria-haspopup="menu" title={s.message} onClick={openMenu}>
              <StatusRing state={ring} size={14} />
              <RailWord word={s.next === null ? undefined : timeOf(new Date(s.next))} />
              <span className="kd-session-words">
                <span className="kd-session-name">{name}</span>
                <span className="kd-session-status" data-wrap>
                  {`${nextWords(s, props.schedules, props.now)} · ${howOften(s.when)}`}
                </span>
                {s.error !== undefined && <span className="kd-session-since">{`Didn't start: ${s.error}`}</span>}
                {s.skipped && <span className="kd-session-since">{saysSkipped(s.skipped, props.now)}</span>}
                {s.earlier !== undefined && (
                  <span className="kd-session-since">
                    {`${s.earlier} earlier ${s.earlier === 1 ? "run" : "runs"} in History`}
                  </span>
                )}
                <PathLine path={shortPath(s.folder)} folder={s.folder} workLeft={undefined} />
              </span>
            </button>
          </ContextMenu>
        );
      })}
    </section>
  );
}

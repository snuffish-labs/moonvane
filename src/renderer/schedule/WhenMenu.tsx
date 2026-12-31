// The clock in New session's message box and what it opens (plan LD9, board New-session-when): when the session starts,
// now or on a schedule.

import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { type KeyboardEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { nextOf, type When } from "../../shared/schedule.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { DAYS, EVERY_DAY, type Kind, kindOf, saysWhen, WEEKDAYS } from "./words.js";
import "./schedule.css";

const CHOICES: readonly { kind: Kind; label: string }[] = [
  { kind: "now", label: "Now" },
  { kind: "once", label: "Once…" },
  { kind: "daily", label: "Every day" },
  { kind: "weekdays", label: "Weekdays" },
  { kind: "weekly", label: "Every week…" },
];

const two = (n: number) => String(n).padStart(2, "0");
/** A moment as the date and time fields hold it. */
const fieldsOf = (at: Date) => ({
  date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`,
  time: `${two(at.getHours())}:${two(at.getMinutes())}`,
});
const timeIn = (when: When | null) => {
  if (!when) return "08:00";
  return "at" in when ? fieldsOf(new Date(when.at)).time : when.time;
};

/** `kind` of schedule, keeping the time of the one before it. One for a day starts on the first that time comes. */
function whenOf(kind: Exclude<Kind, "now">, was: When | null, now: number): When {
  const time = timeIn(was);
  if (kind === "daily") return { days: EVERY_DAY, time };
  if (kind === "weekdays") return { days: WEEKDAYS, time };
  const first = nextOf({ days: EVERY_DAY, time }, now) ?? now;
  return kind === "once" ? { at: first } : { days: [new Date(first).getDay()], time };
}

/** A date. Half written it says nothing, so what it held stands, and comes back when you leave it like that. */
function DateField(props: { value: string; min: string; onChange: (to: string) => void }) {
  const { value, min, onChange } = props;
  return (
    <input
      className="kd-when-field"
      type="date"
      aria-label="Date"
      min={min}
      // Without a last year it takes one of six digits.
      max="9999-12-31"
      defaultValue={value}
      onChange={(e) => e.target.value && onChange(e.target.value)}
      onBlur={(e) => {
        if (e.target.value === "") e.target.value = value;
      }}
    />
  );
}

/** "9:30", "0930", "9.30" or "9" as "09:30" and "09:00"; null for what is no time of the day. */
function timeWritten(text: string): string | null {
  const [, hours, minutes = "00"] = /^([01]?\d|2[0-3])(?:[:.]?([0-5]\d))?$/.exec(text.trim()) ?? [];
  return hours === undefined ? null : `${hours.padStart(2, "0")}:${minutes}`;
}

/** A time in 24 hours: Chromium's own field has AM and PM where the computer does. While what you wrote is no time, the one before it stands. */
function TimeField({ value, onChange }: { value: string; onChange: (to: string) => void }) {
  const before = useRef(value);
  return (
    <input
      className="kd-when-field"
      type="text"
      aria-label="Time"
      maxLength={5}
      defaultValue={value}
      onFocus={(e) => {
        before.current = value;
        e.target.select();
      }}
      onChange={(e) => onChange(timeWritten(e.target.value) ?? before.current)}
      onBlur={(e) => {
        e.target.value = value;
      }}
    />
  );
}

/** The day and the time of what is picked. */
function Fields({ when, now, onPick }: { when: When; now: number; onPick: (to: When) => void }) {
  const time = timeIn(when);
  const once = "at" in when ? fieldsOf(new Date(when.at)) : null;
  const at = (date: string, to: string) => {
    const moment = new Date(`${date}T${to}`).getTime();
    // A year with a digit too many is no date.
    if (!Number.isNaN(moment)) onPick({ at: moment });
  };
  return (
    <>
      {once && (
        <>
          <span>On</span>
          <DateField value={once.date} min={fieldsOf(new Date(now)).date} onChange={(date) => at(date, time)} />
        </>
      )}
      {!("at" in when) && kindOf(when) === "weekly" && (
        <>
          <span>On</span>
          <span className="kd-select">
            <select
              className="kd-when-field"
              aria-label="Day"
              value={when.days[0]}
              onChange={(e) => onPick({ days: [Number(e.target.value)], time })}
            >
              {/* The week starts on Monday. */}
              {[...WEEKDAYS, 6, 0].map((day) => (
                <option key={day} value={day}>
                  {DAYS[day]}
                </option>
              ))}
            </select>
          </span>
        </>
      )}
      <span>{once || kindOf(when) === "weekly" ? "at" : "At"}</span>
      <TimeField
        value={time}
        onChange={(to) => ("at" in when ? at(fieldsOf(new Date(when.at)).date, to) : onPick({ ...when, time: to }))}
      />
    </>
  );
}

export function WhenMenu(props: {
  /** Null for now. */
  when: When | null;
  /** Why this session can only start now; the menu then says so in place of its choices. */
  cant: string | undefined;
  disabled: boolean;
  now: number;
  onPick: (when: When | null) => void;
  /** Goes back to the message, once a pick is done. */
  onDone: () => void;
}) {
  const { when, cant, now } = props;
  const [open, setOpen] = useState(false);
  const [went, setWent] = useState(false);
  const rows = useRef<HTMLDivElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  const kind = kindOf(when);
  const done = () => {
    setWent(true);
    setOpen(false);
    props.onDone();
  };
  const pick = (to: Kind) => {
    if (to === "now") {
      props.onPick(null);
      return done();
    }
    // Drawn at once, so its day or time can be written right after its number.
    if (to !== kind) flushSync(() => props.onPick(whenOf(to, when, now)));
    fields.current?.querySelector<HTMLElement>("input, select")?.focus();
  };
  /** What a key does in the menu; undefined where it is the field's own, or nobody's. */
  const actOf = ({ key, target }: KeyboardEvent): (() => void) | undefined => {
    if (target instanceof HTMLInputElement) return key === "Enter" ? done : undefined;
    if (target instanceof HTMLSelectElement) return undefined;
    const numbered = CHOICES[Number(key) - 1];
    if (numbered) return () => pick(numbered.kind);
    const step = { ArrowDown: 1, ArrowUp: -1 }[key];
    if (step === undefined) return undefined;
    const buttons = [...(rows.current?.querySelectorAll("button") ?? [])];
    const here = buttons.findIndex((b) => b === document.activeElement);
    return () => buttons.at((here + step) % buttons.length)?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // It is over the window, whose own keys these would be too.
    if (e.key !== "Escape") e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey || cant !== undefined) return;
    const act = actOf(e);
    if (!act) return;
    e.preventDefault();
    act();
  };
  const says = when ? saysWhen(when, now) : "now";
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setWent(false);
        setOpen(next);
      }}
    >
      <PopoverTrigger
        className="kd-button kd-when"
        data-variant="secondary"
        data-on={when ? "" : undefined}
        aria-label={`When it starts: ${says}`}
        title={when ? `Starts ${says}` : "Start at a set time"}
        disabled={props.disabled}
      >
        <svg width={14} height={14} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </PopoverTrigger>
      <PopoverContent
        className="kd-ctx kd-when-menu"
        aria-label="When it starts"
        align="end"
        sideOffset={4}
        initialFocus={() => rows.current?.querySelector<HTMLElement>("[aria-pressed=true]")}
        finalFocus={went ? "none" : "trigger"}
        onKeyDown={onKeyDown}
      >
        {cant === undefined ? (
          <>
            <div ref={rows}>
              {CHOICES.map((c, i) => (
                <button
                  key={c.kind}
                  type="button"
                  className="kd-ctx-item kd-when-choice"
                  aria-pressed={c.kind === kind}
                  onClick={() => pick(c.kind)}
                >
                  <span>{c.label}</span>
                  <Kbd keys={String(i + 1)} />
                </button>
              ))}
            </div>
            <div className="kd-ctx-rule" />
            {when && (
              <div ref={fields} className="kd-when-fields">
                {/* A field holds what is written in it, so another kind of schedule gets fields of its own. */}
                <Fields key={kind} when={when} now={now} onPick={props.onPick} />
              </div>
            )}
            <p className="kd-when-says">
              Runs while MoonVane is open. A missed one runs once when you open it. What it may not do by itself waits
              in Needs you.
            </p>
          </>
        ) : (
          <p className="kd-when-says">{cant}</p>
        )}
      </PopoverContent>
    </Popover>
  );
}

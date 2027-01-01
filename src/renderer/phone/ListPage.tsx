import { useState } from "react";
import type { PhoneAt, PhoneList, PhoneRow } from "../../shared/phone.js";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { inApp } from "./in-app.js";
import type { Notify } from "./notify.js";
import { type Heard, Lost, LostFoot, Problem, useNow } from "./Parts.js";
import { send } from "./send.js";
import { when } from "./times.js";

type RowProps = {
  row: PhoneRow;
  now: number;
  spin: boolean;
  onOpen: () => void;
  onUndo: (row: PhoneRow, session: string) => void;
};

/** A row that opens; one just answered has Undo instead, until its answer goes (board PH-answered). */
function Row({ row, now, spin, onOpen, onUndo }: RowProps) {
  const { ring, name, line, until, session } = row;
  const text = (
    <>
      {ring === "working" && !spin ? <Spark size={14} /> : <StatusRing state={ring} size={14} />}
      <span className="kp-text">
        <span className="kp-name">{name}</span>
        <span className="kp-line">
          {until === undefined ? line : `${line}, goes in ${Math.max(0, Math.ceil((until - now) / 1000))} s`}
        </span>
      </span>
    </>
  );
  if (until !== undefined && session !== null)
    return (
      <div className="kp-row">
        {text}
        <button type="button" className="kp-link" aria-label={`Undo ${name}`} onClick={() => onUndo(row, session)}>
          Undo
        </button>
      </div>
    );
  return (
    <button type="button" className="kp-row" onClick={onOpen}>
      {text}
      <span className="kp-at">{when(row, now)}</span>
    </button>
  );
}

type Props = {
  list: PhoneList;
  notify: Notify;
  onOpen: (at: PhoneAt) => void;
  onSaid: (text: string) => void;
  onRetry: () => void;
} & Heard;

/** Boards PH-list, PH-empty, PH-lost, PH-answered, PH-notify and IA-computers-mid-lost. */
export function ListPage({ list, notify, onOpen, onSaid, onRetry, ...heard }: Props) {
  const now = useNow(heard, list.waiting.some((r) => r.until !== undefined) ? 1000 : 30_000);
  const [problem, setProblem] = useState<string | null>(null);
  const undo = async ({ id, name }: PhoneRow, session: string) => {
    const why = await send("/api/undo", { session, card: id });
    setProblem(why);
    if (why === null) onSaid(`Undid ${name}.`);
  };
  let workingShown = false;
  const rows = (of: readonly PhoneRow[], at: (row: PhoneRow) => PhoneAt) => (
    <ul className="kp-rows">
      {of.map((row) => {
        const spin = row.ring === "working" && !workingShown;
        if (spin) workingShown = true;
        return (
          <li key={`${row.session} ${row.id}`}>
            <Row row={row} now={now} spin={spin} onOpen={() => onOpen(at(row))} onUndo={undo} />
          </li>
        );
      })}
    </ul>
  );
  return (
    <>
      <div className="kp-body">
        <h1>Needs you</h1>
        {heard.lost ? (
          <Lost {...heard} />
        ) : (
          <p className="kp-note">{inApp() ? "Heard from just now" : `${list.computer} · heard from just now`}</p>
        )}
        {problem && <Problem>{problem}</Problem>}
        {notify.problem && <Problem>{notify.problem}</Problem>}
        {notify.asking === "ask" && (
          <section className="kp-rows kp-ask">
            <h2 className="kp-name">Hear when something needs you</h2>
            <p className="kp-line">A notification names the session, never the command or the question.</p>
            <div className="kp-ask-buttons">
              <Button variant="secondary" onClick={notify.notNow}>
                Not now
              </Button>
              <Button variant="primary" onClick={notify.turnOn}>
                Turn on
              </Button>
            </div>
          </section>
        )}
        {list.waiting.length > 0 ? (
          rows(list.waiting, ({ session, id, inChat }) => ({ session, card: inChat ? null : id }))
        ) : (
          <p className="kp-rows kp-none">Nothing needs you.</p>
        )}
        {list.sessions.length > 0 && (
          <>
            <h2>Sessions</h2>
            {rows(list.sessions, ({ session }) => ({ session, card: null }))}
          </>
        )}
        {notify.asking === "later" && (
          <button type="button" className="kp-link" onClick={notify.turnOn}>
            Turn on notifications
          </button>
        )}
      </div>
      {inApp() && heard.lost && <LostFoot onRetry={onRetry} />}
    </>
  );
}

import { useEffect, useRef, useState } from "react";
import type { PhoneSession } from "../../shared/phone.js";
import { inApp } from "./in-app.js";
import { type Heard, Lost, LostFoot, Problem, Said, Top, useNow } from "./Parts.js";
import { send } from "./send.js";
import { when } from "./times.js";

type Props = {
  session: PhoneSession;
  /** What you have written and not sent, which outlives the page. */
  draft: string;
  onDraft: (text: string) => void;
  onBack: () => void;
} & Heard;

/** What the session does or waits for, or why it can't go on. */
function State({ session, now }: { session: PhoneSession; now: number }) {
  const { running, ring, line, latest } = session;
  if (!running) return <p className="kp-note">{line}. It can't take a message until it runs on your computer.</p>;
  if (latest?.failed !== undefined && ring !== "working")
    return <p className="kp-problem">Ended with an error. {latest.failed}</p>;
  return (
    <p className="kp-note" data-ring={ring}>
      {[line, when(session, now)].filter(Boolean).join(" · ")}
    </p>
  );
}

/** Board PH-session: its latest turn, and a field to write to it. */
export function SessionPage({ session, draft, onDraft, onBack, ...heard }: Props) {
  const { id, name, ring, running, latest, unread } = session;
  const now = useNow(heard, 30_000);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  /** You are at the end, and stay there as Claude writes. */
  const atEnd = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new words are what moves the end.
  useEffect(() => {
    if (atEnd.current && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [latest, unread, problem]);
  const typed = useRef(draft);
  typed.current = draft;
  const write = async () => {
    setBusy(true);
    const why = await send("/api/message", { session: id, text: draft });
    setBusy(false);
    setProblem(why);
    if (why === null) {
      atEnd.current = true;
      // You may have typed on while it went.
      onDraft(typed.current.startsWith(draft) ? typed.current.slice(draft.length).trimStart() : typed.current);
    }
  };
  return (
    <>
      <div
        className="kp-body"
        ref={body}
        onScroll={({ currentTarget: el }) => {
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
      >
        <Top ring={ring} name={<h1 className="kp-cut">{name}</h1>} onBack={onBack} />
        {heard.lost && <Lost {...heard} />}
        {latest?.words.map(({ from, text }, i) => {
          // The turn only grows at its end.
          const key = `${i} ${from}`;
          return from === "claude" ? (
            <Said key={key} text={text} />
          ) : (
            <p key={key} className="kp-mine">
              {text}
            </p>
          );
        })}
        <State session={session} now={now} />
        {unread.map((text, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: they go in this order, and two can be the same.
          <div key={i} className="kp-waits">
            <p className="kp-mine">{text}</p>
            <p className="kp-note">Goes to Claude when {running ? "this turn ends" : "it runs again"}</p>
          </div>
        ))}
        {problem && <Problem>{problem}</Problem>}
      </div>
      <form
        className="kp-foot"
        onSubmit={(e) => {
          e.preventDefault();
          void write();
        }}
      >
        <div className="kp-write">
          <textarea
            className="kp-field"
            rows={1}
            aria-label="Message Claude"
            placeholder="Message Claude"
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
          />
          <button type="submit" className="kp-send" disabled={busy || !running || draft.trim() === ""}>
            Send
          </button>
        </div>
      </form>
    </>
  );
}

/** Shown when a session viewed on the phone was closed or archived on the computer. */
export function ClosedSession({ onBack, onRetry, ...heard }: { onBack: () => void; onRetry: () => void } & Heard) {
  return (
    <>
      <div className="kp-body">
        <Top ring="idle" name={null} onBack={onBack} />
        {heard.lost && <Lost {...heard} />}
        <h1>Session closed</h1>
        <p>It was archived or closed on your computer.</p>
      </div>
      {inApp() && heard.lost && <LostFoot onRetry={onRetry} />}
    </>
  );
}

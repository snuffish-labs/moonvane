import type { AskedInChat } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { clockTime } from "../clock.js";
import { ageOf } from "../window/sessions.js";
import "./asked.css";

/** A question Claude asked in a session's chat, walked with the same keys as the cards (board 5A, plan AW2). */
export type AskedEntry = { asked: AskedInChat; card: { id: string; kind: "asked" } };

export const askedEntry = (asked: AskedInChat): AskedEntry => ({
  asked,
  card: { id: `asked:${asked.sessionId}/${asked.at}`, kind: "asked" },
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** `asked 11:02 · waits 2h 10m`; only when it was asked in its first minute. */
function whenOf(at: number, now: number): string {
  const asked = `asked ${clockTime(at, now)}`;
  const ms = now - at;
  if (ms < MINUTE) return asked;
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const more = ms >= HOUR && ms < 24 * HOUR && minutes > 0 ? ` ${minutes}m` : "";
  return `${asked} · waits ${ageOf(ms)}${more}`;
}

/** Its coordinator left it to you, and `why` stands in that one's conversation. */
const PassedOn = ({ why }: { why: string }) => (
  <>
    <span title={why}>
      passed on by the coordinator<span className="kd-sr-only">: {why}</span>
    </span>{" "}
    ·{" "}
  </>
);

function Row({ entry, session, now }: { entry: AskedEntry; session: string; now: number }) {
  const { passedOn } = entry.asked;
  return (
    <>
      <svg className="kd-needs-asked-mark" viewBox="0 0 14 14" aria-hidden="true">
        <path d="M1.5 2.5 H12.5 V9.5 H6 L3 12.5 V9.5 H1.5 Z" />
      </svg>
      <span className="kd-needs-asked-words">
        <span className="kd-needs-asked-question">“{entry.asked.question}”</span>
        <span className="kd-needs-asked-when">
          {session} · {passedOn && <PassedOn why={passedOn.why} />}
          {whenOf(entry.asked.at, now)}
        </span>
      </span>
    </>
  );
}

/** The quiet group under the cards: what Claude asked in the chats. The open row has Answer, which goes to its chat. */
export function Asked(props: {
  entries: readonly AskedEntry[];
  /** The open row's id, when the open card is one of these. */
  open: string | undefined;
  sessionName: (sessionId: string) => string;
  now: number;
  onOpen: (id: string) => void;
  onAnswer: (sessionId: string) => void;
  skip: (() => void) | null;
}) {
  const { entries, open, sessionName, now, onOpen, onAnswer, skip } = props;
  if (entries.length === 0) return null;
  return (
    <section className="kd-needs-pulls" aria-label="Asked in the chat">
      <h2 className="kd-needs-pulls-title">Asked in the chat · {entries.length}</h2>
      {entries.map((entry) => {
        const { id } = entry.card;
        const session = sessionName(entry.asked.sessionId);
        const answer = () => onAnswer(entry.asked.sessionId);
        const top = { kind: "none" as const, label: `Asked in the chat · ${session}` };
        if (id !== open)
          return (
            <ContextMenu
              key={id}
              className="kd-needs-menu"
              top={top}
              groups={[
                [
                  { label: "Open", onSelect: () => onOpen(id) },
                  { label: "Answer", onSelect: answer },
                ],
              ]}
            >
              <button type="button" className="kd-needs-row kd-needs-asked" onClick={() => onOpen(id)}>
                <Row entry={entry} session={session} now={now} />
              </button>
            </ContextMenu>
          );
        return (
          <ContextMenu
            key={id}
            className="kd-needs-menu"
            top={top}
            groups={[
              [
                { label: "Answer", keys: "↵", onSelect: answer },
                ...(skip ? [{ label: "Skip", keys: "S", onSelect: skip }] : []),
              ],
            ]}
          >
            <div id={`kd-needs-${id}`} className="kd-needs-open kd-needs-asked" tabIndex={-1} data-view-focus>
              <Row entry={entry} session={session} now={now} />
              <Button variant="primary" kbd="↵" onClick={answer}>
                Answer
              </Button>
            </div>
          </ContextMenu>
        );
      })}
    </section>
  );
}

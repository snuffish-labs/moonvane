import { type AskedEntry, type StuckEntry, wordsOf } from "../../shared/cards.js";
import { whenAsked } from "./row.js";

/** What Claude asked in a chat is quieter than a card (board 5A): a speech bubble, never a ring, since a ring counts. */
export const AskedMark = () => (
  <svg className="kd-needs-asked-mark" viewBox="0 0 14 14" aria-hidden="true">
    <path d="M1.5 2.5 H12.5 V9.5 H6 L3 12.5 V9.5 H1.5 Z" />
  </svg>
);

/** Its coordinator left it to you, and `why` stands in that one's conversation. */
export const PassedOn = ({ why }: { why: string }) => (
  <span title={why}>
    passed on by the coordinator<span className="kd-sr-only">: {why}</span>
  </span>
);

/** The open question from a chat (plan AW2), which is answered there. */
export function AskedView({ entry, now }: { entry: AskedEntry | StuckEntry; now: number }) {
  const { passedOn } = entry.asked;
  return (
    <>
      <h2 className="kd-needs-said-to-you">{wordsOf(entry).row}</h2>
      <p className="kd-card-note">
        {passedOn && (
          <>
            <PassedOn why={passedOn.why} /> ·{" "}
          </>
        )}
        {whenAsked(entry, now)}
      </p>
    </>
  );
}

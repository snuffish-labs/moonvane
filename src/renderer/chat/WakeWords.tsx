import { useState } from "react";
import { SessionLink } from "./SessionLink.js";
import { moreWords, type Wake, wakeWords } from "./said.js";

/** A fact of a wake as main writes it: its time, the session's link, and what happened. */
const FACT = /^(.+?) \[((?:\\.|[^\\\]])*)\]\(session:(\w+)\)(.*)$/;

function Fact({ line }: { line: string }) {
  const [, time, name = "", link = "", rest] = FACT.exec(line) ?? [];
  if (time === undefined) return line;
  return (
    <>
      <span className="kd-wake-time">{time}</span> <SessionLink link={link}>{name.replace(/\\(.)/g, "$1")}</SessionLink>
      {rest}
    </>
  );
}

/**
 * What woke a coordinator, in few words: the first thing that happened, and how many more there were. All of it is a
 * button, as an older turn's row is, that opens everything the coordinator was told, and folds it again.
 */
export function WakeWords({ wake, text }: { wake: Wake; text: string }) {
  const [open, setOpen] = useState(false);
  const more = open ? "Show less" : moreWords(wake);
  return (
    <>
      <button
        type="button"
        className="kd-wake"
        title={open ? undefined : "Show all that the coordinator was told"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="kd-wake-words">{wakeWords(wake, Date.now())}</span>{" "}
        {more && <span className="kd-wake-more">{more}</span>}
      </button>
      {open && (
        <ul className="kd-wake-facts">
          {text.split("\n").map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's lines never change or reorder.
            <li key={i}>
              <Fact line={line} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

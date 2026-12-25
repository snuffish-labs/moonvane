import { type ReactNode, useState } from "react";
import { Folded } from "../find/unfold.js";
import { SessionLink } from "./SessionLink.js";
import { moreWords, type Wake, wakeWords } from "./said.js";

/** A fact of a wake as main writes it: its time, a session's link, and what happened, where another link can stand. */
const FACT = /^(\S+(?: \d\d:\d\d)?) (?=\[)/;
const LINK = /\[((?:\\.|[^\\\]])*)\]\(session:(\w+)\)/;

/** A line's words, with each session's link in them one that opens it, but for what stands in quotes: others wrote that. */
function linked(words: string): ReactNode {
  const [found, name = "", link = ""] = LINK.exec(words) ?? [];
  const at = words.indexOf(found ?? "");
  if (found === undefined || words.slice(0, at).includes("“")) return words;
  return (
    <>
      {words.slice(0, at)}
      <SessionLink link={link}>{name.replace(/\\(.)/g, "$1")}</SessionLink>
      {linked(words.slice(at + found.length))}
    </>
  );
}

function Fact({ line }: { line: string }) {
  const [, time] = FACT.exec(line) ?? [];
  if (time === undefined) return line;
  return (
    <>
      <span className="kd-wake-time">{time}</span> {linked(line.slice(time.length + 1))}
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
      <Folded open={open} onUnfold={() => setOpen(true)}>
        {() => (
          <ul className="kd-wake-facts">
            {text.split("\n").map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a sent message's lines never change or reorder.
              <li key={i}>
                <Fact line={line} />
              </li>
            ))}
          </ul>
        )}
      </Folded>
    </>
  );
}

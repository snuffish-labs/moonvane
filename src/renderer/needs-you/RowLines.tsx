import type { ReactNode } from "react";
import { AskText } from "./AskText.js";

/** What a row of the list says (board NY-question): what it is about and its age, what is asked or new, then its kind and place. */
export function RowLines(props: {
  title: string;
  /** How long ago; nothing where that says nothing. */
  age?: string;
  words: string;
  /** `words` is a command. */
  command?: boolean;
  /** Its last line. */
  children?: ReactNode;
}) {
  const { title, age, words, command = false, children } = props;
  return (
    <>
      <span className="kd-needs-row-top">
        <span className="kd-needs-row-title">{title}</span>
        {age !== undefined && <span className="kd-needs-age">{age}</span>}
      </span>
      <AskText asked={words} command={command ? words : null} />
      {children && <span className="kd-needs-row-about">{children}</span>}
    </>
  );
}

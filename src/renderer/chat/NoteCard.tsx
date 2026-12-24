import type { ComponentProps, ReactNode } from "react";
import type { Note } from "./notes.js";
import "./notes.css";

interface NoteCardProps extends Omit<ComponentProps<"li">, "className"> {
  n: number;
  note: Note;
  /** The quote on one line and what you wrote on two. */
  folded: boolean;
  /** What stands after the note, such as × while it waits in the message box. */
  children?: ReactNode;
}

/** A note attached to a message: its number, what it is about, and what you wrote. */
export function NoteCard({ n, note, folded, children, ...rest }: NoteCardProps) {
  return (
    <li {...rest} className="kd-note">
      <span className="kd-note-n">{n}</span>
      <span className="kd-note-said">
        <span className="kd-note-quote" data-folded={folded || undefined}>
          {note.quote}
        </span>
        {note.text && (
          <span className="kd-note-text" data-folded={folded || undefined}>
            {note.text}
          </span>
        )}
      </span>
      {children}
    </li>
  );
}

import type { UIMessage } from "@tanstack/ai";
import { useState } from "react";
import type { ChatSlotProps } from "../session/types.js";
import { type AttachedNote, splitNotes, withNotes } from "./notes.js";
import { saidBy } from "./said.js";
import { surfaceReplyOf } from "./UserMessage.js";

/** A message's own text; a stored one has only a placeholder for each image. */
const typedIn = (m: UIMessage) =>
  m.parts.map((p) => (p.type === "text" && p.content !== "[image]" ? p.content : "")).join("");

type Props = Pick<ChatSlotProps, "live" | "visible" | "setDraft" | "rewind">;

interface Sends {
  send: (text: string) => void;
  /** Without what stands in the message box. */
  sendBeside: (text: string) => void;
}

/** The notes that go with your next message, and what the message box and the log do with them. */
export function useNotes({ live, visible, setDraft, rewind }: Props, { send, sendBeside }: Sends) {
  const [notes, setNotes] = useState<readonly AttachedNote[]>([]);
  /** The note you point at, on its mark or in the message box: both light up. */
  const [lit, setLit] = useState<string | null>(null);
  // Each note you are done with puts you back in the message box.
  const [done, setDone] = useState(0);
  const drop = (id: string) => {
    setNotes((now) => now.filter((n) => n.id !== id));
    setLit(null);
  };
  return {
    /** You can write to Claude, and this chat is the one you see. */
    on: live && visible,
    notes,
    lit,
    setLit,
    done,
    /** Attaches the note, in the place of the one it is an edit of. */
    add: (note: AttachedNote) => {
      setNotes((now) =>
        now.some((n) => n.id === note.id) ? now.map((n) => (n.id === note.id ? note : n)) : [...now, note],
      );
      setDone((n) => n + 1);
    },
    remove: (id: string) => {
      drop(id);
      setDone((n) => n + 1);
    },
    sendWith: (words: string) => {
      send(withNotes(words, notes));
      setNotes([]);
      setLit(null);
    },
    sendAlone: (note: AttachedNote) => {
      sendBeside(withNotes("", [note]));
      drop(note.id);
      setDone((n) => n + 1);
    },
    /** A message you rewind to comes back in the box, its notes as notes. */
    rewind:
      rewind &&
      ((message: UIMessage) => {
        rewind(message);
        if (saidBy(message) || surfaceReplyOf(message)) return;
        const { words, notes: back } = splitNotes(typedIn(message));
        if (back.length > 0) setDraft(words);
        setNotes(back.map((note) => ({ ...note, id: crypto.randomUUID(), place: { nth: 0 } })));
      }),
  };
}

export type Noted = ReturnType<typeof useNotes>;

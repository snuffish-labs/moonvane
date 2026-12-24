import { useLayoutEffect, useState } from "react";
import type { ChatSlotProps } from "../session/types.js";
import { type AttachedNote, splitNotes, withNotes } from "./notes.js";

type Props = Pick<ChatSlotProps, "live" | "visible" | "draft" | "setDraft">;

interface Sends {
  send: (text: string) => void;
  /** Without what stands in the message box. */
  sendBeside: (text: string) => void;
}

/** The notes that go with your next message, and what the message box and the log do with them. */
export function useNotes({ live, visible, draft, setDraft }: Props, { send, sendBeside }: Sends) {
  const [notes, setNotes] = useState<readonly AttachedNote[]>([]);
  /** The note you point at, on its mark or in the message box: both light up. */
  const [lit, setLit] = useState<string | null>(null);
  /** The note you write, or change: the log then stays where it is. */
  const [writing, setWriting] = useState<AttachedNote | null>(null);
  // Each note you are done with puts you back in the message box.
  const [done, setDone] = useState(0);
  // A message with notes that comes back in the box, by a rewind or since it didn't go, has them back as notes.
  useLayoutEffect(() => {
    const { words, notes: back } = splitNotes(draft);
    if (back.length === 0) return;
    setDraft(words);
    setNotes((now) => [...now, ...back.map((note) => ({ ...note, id: crypto.randomUUID(), place: { nth: 0 } }))]);
  }, [draft, setDraft]);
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
    writing,
    setWriting,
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
  };
}

export type Noted = ReturnType<typeof useNotes>;

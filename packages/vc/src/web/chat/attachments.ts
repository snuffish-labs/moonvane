import { useCallback, useMemo, useRef, useState } from "react";
import { attachmentProblem, readImage, type Attachment } from "./images";

/**
 * The composer's pasted images, owned above the chat and the screen pane so every Send path
 * (Enter, the screen's Send button, its hotkey) takes them and clears them.
 * Reads go through a ref: an image still loading when the user sends must not bring back the sent ones.
 */
export function useAttachments(onError: (message: string) => void) {
  const [attachments, setState] = useState<Attachment[]>([]);
  const current = useRef(attachments);
  const set = useCallback((next: Attachment[]) => {
    current.current = next;
    setState(next);
  }, []);
  const attach = useCallback(
    async (files: File[]) => {
      let read: Attachment[];
      try {
        read = await Promise.all(files.map(readImage));
      } catch (e) {
        return onError((e as Error).message);
      }
      const next = [...current.current, ...read];
      const problem = attachmentProblem(next);
      if (problem) onError(problem);
      else set(next);
    },
    [onError, set],
  );
  const remove = useCallback((id: string) => set(current.current.filter((a) => a.id !== id)), [set]);
  /** Puts `file` in the image's place (Klådler draws on a pasted image); nothing if it was sent or removed meanwhile. */
  const replace = useCallback(
    async (id: string, file: File) => {
      let read: Attachment;
      try {
        read = await readImage(file);
      } catch (e) {
        return onError((e as Error).message);
      }
      // The same id keeps its thumbnail, so focus can go back to it.
      const next = current.current.map((a) => (a.id === id ? { ...read, id } : a));
      const problem = attachmentProblem(next);
      if (problem) onError(problem);
      else set(next);
    },
    [onError, set],
  );
  /** Empties the list and returns what was in it, for the message being sent. */
  const take = useCallback(() => {
    const list = current.current;
    if (list.length) set([]);
    return list;
  }, [set]);
  return useMemo(
    () => ({ attachments, attach, remove, replace, take }),
    [attachments, attach, remove, replace, take],
  );
}

export type Attachments = ReturnType<typeof useAttachments>;

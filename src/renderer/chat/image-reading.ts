// Reads an image that Claude names in the chat, through main, once it is near the view.

import { createContext, type RefObject, useContext, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { NamedImage } from "../../shared/ipc.js";
import { errorText } from "../error-text.js";

/** Reads the image at a path Claude names in this chat's session. Null where no session does. */
export const ImagesContext = createContext<((path: string) => Promise<NamedImage>) | null>(null);

/** The turn an image is named in: `endedAt` is when it was over (ms), null while it runs or where that isn't known. */
export const ImageTurnContext = createContext<{ live: boolean; endedAt: number | null }>({
  live: false,
  endedAt: null,
});

/** Has `draw` change how tall `what` is, and keeps what you read in its place (`useLogPlace`). */
export const GrowsContext = createContext<(what: Element, draw: () => void) => void>((_what, draw) => flushSync(draw));

export type ImageReading =
  | { state: "reading" }
  /** `changed`: the file was written again after Claude's turn, so this may not be the image it named. */
  | { state: "read"; image: NamedImage; width: number; height: number; changed: boolean }
  | { state: "failed"; why: string };

/** An image's own size. It is decoded by then, so it takes its room at once when it is drawn. */
async function sizeOf({ src, file }: NamedImage): Promise<{ width: number; height: number }> {
  const picture = new Image();
  picture.src = src;
  await picture.decode().catch(() => {
    throw new Error(`${file.slice(file.lastIndexOf("/") + 1)} is damaged`);
  });
  return { width: picture.naturalWidth, height: picture.naturalHeight };
}

/** Calls `then` once `what` is within a screen of the log's view; at once outside a log. Returns what calls it off. */
function whenNear(what: Element, then: () => void): () => void {
  const root = what.closest(".kd-chat");
  if (!root || typeof IntersectionObserver === "undefined") {
    then();
    return () => undefined;
  }
  const seen = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      then();
    },
    { root, rootMargin: "100% 0px" },
  );
  seen.observe(what);
  return () => seen.disconnect();
}

/**
 * The image at `path`, read when `ref` comes near the view. Claude may name one before it makes it, so while its turn
 * runs one that can't be read is still being waited for, and it is read again once the turn is over.
 */
export function useImage(path: string, ref: RefObject<Element | null>): ImageReading {
  const read = useContext(ImagesContext);
  const { live, endedAt } = useContext(ImageTurnContext);
  const grows = useContext(GrowsContext);
  const [reading, setReading] = useState<ImageReading>({ state: "reading" });
  useEffect(() => {
    const what = ref.current;
    if (!what || !read) return;
    let off = false;
    const show = (next: ImageReading) => {
      if (!off) grows(what, () => setReading(next));
    };
    const cancel = whenNear(what, () => {
      read(path)
        .then(async (image) => {
          const changed = endedAt !== null && image.changedAt > endedAt;
          show({ state: "read", image, ...(await sizeOf(image)), changed });
        })
        .catch((err: unknown) => {
          if (!live) show({ state: "failed", why: errorText(err) });
        });
    });
    return () => {
      off = true;
      cancel();
    };
  }, [read, path, live, endedAt, grows, ref]);
  return reading;
}

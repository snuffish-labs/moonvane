import type { FileDiff } from "@moonvane/core";
import { type KeyboardEvent, useContext, useEffect, useState } from "react";
import { errorText } from "../error-text.js";
import { ImageView } from "../parts/ImageView.js";
import { ReadImage } from "./read-image.js";
import "./image-diff.css";

/** The pictures Chromium draws that git calls binary. An SVG is text, so its lines show. */
const TYPES: Record<string, string> = {
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
const typeOf = (path: string) => TYPES[path.slice(path.lastIndexOf(".") + 1).toLowerCase()];

/** Keys pressed in the opened picture stay in it: the review around it would mark the file viewed on V, and close on Esc. */
function keepInViewer(e: KeyboardEvent) {
  if ((e.target as Element).closest('[role="dialog"]')) e.stopPropagation();
}

type Shown = { state: "reading" } | { state: "read"; src: string } | { state: "error"; message: string };

/** One picture, scaled down to fit and opened at full size by a click, under when it was so and its size in pixels. */
function Picture(props: {
  blob: string;
  type: string;
  path: string;
  when: "Before" | "After" | null;
  read: (blob: string) => Promise<string>;
}) {
  const { blob, type, path, when, read } = props;
  const [shown, setShown] = useState<Shown>({ state: "reading" });
  const [size, setSize] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a blob always holds the same bytes, whoever reads it.
  useEffect(() => {
    let here = true;
    setShown({ state: "reading" });
    setSize(null);
    read(blob).then(
      (bytes) => here && setShown({ state: "read", src: `data:${type};base64,${bytes}` }),
      (err: unknown) => here && setShown({ state: "error", message: errorText(err) }),
    );
    return () => {
      here = false;
    };
  }, [blob, type]);
  const caption = [when, size].filter(Boolean).join(" · ");
  return (
    <figure className="kd-image-diff-side" onKeyDown={keepInViewer}>
      <figcaption>{caption}</figcaption>
      {shown.state === "reading" && <p className="kd-image-diff-note">Reading the image…</p>}
      {shown.state === "error" && (
        <p className="kd-image-diff-note" role="alert">
          {shown.message}
        </p>
      )}
      {shown.state === "read" && (
        <ImageView
          src={shown.src}
          alt={when ? `${path}, ${when.toLowerCase()}` : path}
          onLoad={(e) => setSize(`${e.currentTarget.naturalWidth} × ${e.currentTarget.naturalHeight}`)}
          onError={() => setShown({ state: "error", message: "This image can't be read. The file may be damaged." })}
        />
      )}
    </figure>
  );
}

/**
 * A binary file in a review: a picture as it was and as it is, side by side where there is room; else a line saying so.
 * Nothing for a text file, and nothing, with nothing read, until it is `shown`.
 */
export function BinaryDiff({ file, shown }: { file: FileDiff; shown: boolean }) {
  const read = useContext(ReadImage);
  const type = typeOf(file.path);
  if (!shown || !file.binary) return null;
  if (!read || !type) return <p className="kd-review-note">Binary file, not shown.</p>;
  const before = file.oldBlob;
  const after = file.status === "deleted" ? null : file.blob;
  const both = Boolean(before && after);
  return (
    <div className="kd-image-diff">
      {before && <Picture blob={before} type={type} path={file.path} when={both ? "Before" : null} read={read} />}
      {after && <Picture blob={after} type={type} path={file.path} when={both ? "After" : null} read={read} />}
    </div>
  );
}

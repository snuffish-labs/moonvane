// The live picture of a window that you share on Linux (plan CU5, board CU-shared), without what is around the window in it.

import { useState } from "react";
import type { PicturePart } from "../../shared/other-app.js";
import { solidPart } from "./solid-part.js";

/** Its edges are looked for in a small copy: a picture can be as large as the screen, and comes five times a second. */
const COPY = 480;

function windowIn(picture: HTMLImageElement): PicturePart {
  const { naturalWidth, naturalHeight } = picture;
  const scale = Math.min(1, COPY / Math.max(naturalWidth, naturalHeight));
  const [width, height] = [naturalWidth, naturalHeight].map((side) => Math.max(1, Math.round(side * scale))) as [
    number,
    number,
  ];
  const canvas = new OffscreenCanvas(width, height);
  const copy = canvas.getContext("2d", { willReadFrequently: true });
  if (!copy) throw new Error("The picture can't be read.");
  copy.drawImage(picture, 0, 0, width, height);
  return solidPart(copy.getImageData(0, 0, width, height).data, width, height);
}

const share = (part: number) => `${part * 100}%`;
const around = ({ x, y, width, height }: PicturePart) =>
  `inset(${[y, 1 - x - width, 1 - y - height, x].map(share).join(" ")})`;

export function LivePicture({ src, alt }: { src: string; alt: string }) {
  const [box, setBox] = useState<string | null>(null);
  return (
    <img
      src={src}
      alt={alt}
      style={box === null ? { visibility: "hidden" } : { objectViewBox: box }}
      onLoad={(event) => setBox(around(windowIn(event.currentTarget)))}
    />
  );
}

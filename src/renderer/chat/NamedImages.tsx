// The images Claude names in its text, large in the chat (board CT-image).

import { createContext, type ReactNode, useContext, useRef, useState } from "react";
import { ContextMenu } from "../../ui/components/Menu.js";
import { FullImage } from "../parts/ImageView.js";
import { useNote } from "../review/menus.js";
import { useImage } from "./image-reading.js";
import { pathOf } from "./named-images.js";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The images one block names, side by side as they fit. */
export function ImageRow({ children }: { children?: ReactNode }) {
  return <div className="kd-images">{children}</div>;
}

/** An image as the clipboard takes one, which is as PNG only. */
async function asPng(src: string): Promise<Blob> {
  const picture = new Image();
  picture.src = src;
  await picture.decode();
  const canvas = document.createElement("canvas");
  canvas.width = picture.naturalWidth;
  canvas.height = picture.naturalHeight;
  canvas.getContext("2d")?.drawImage(picture, 0, 0);
  return new Promise((done, fail) =>
    canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error("It couldn't be drawn")))),
  );
}

/** The image at `path` with its name under it. A click opens it at full size; one that can't be read says why. */
export function NamedImage({ path = "" }: { path?: string }) {
  const area = useRef<HTMLDivElement>(null);
  const reading = useImage(path, area);
  const [open, setOpen] = useState(false);
  const { note, copy } = useNote();
  const name = nameOf(path);
  const image = reading.state === "read" ? reading.image : null;
  const show = () => setOpen(true);
  const copyImage = (src: string) => void copy(new ClipboardItem({ "image/png": asPng(src) }), "the image");
  const copyPath = { label: "Copy path", onSelect: () => void copy(image?.file ?? path, "its path") };
  return (
    <>
      {/* The same area whatever it holds: how much taller the image makes it is measured on it. */}
      <ContextMenu
        ref={area}
        className="kd-image"
        top={{ kind: "none", label: name }}
        groups={
          image
            ? [
                [{ label: "Open", keys: "↵", onSelect: show }],
                [{ label: "Copy image", onSelect: () => copyImage(image.src) }, copyPath],
              ]
            : [[copyPath]]
        }
      >
        {reading.state === "read" && (
          <button type="button" className="kd-thumb" aria-label={`View ${name}`} onClick={show}>
            <img src={reading.image.src} alt={name} width={reading.width} height={reading.height} data-menu="" />
          </button>
        )}
        {reading.state === "failed" ? (
          <p className="kd-image-failed">
            {/* All of the path: it may stand nowhere else in the text. */}
            <span className="kd-image-name">{path}</span>{" "}
            {reading.why.startsWith(`${name} `) ? reading.why.slice(name.length + 1) : `can't be shown: ${reading.why}`}
          </p>
        ) : (
          <p className="kd-image-name">
            {name}
            {reading.state === "read" && reading.changed && " · changed after this answer"}
          </p>
        )}
        {note}
      </ContextMenu>
      {image && <FullImage src={image.src} alt={name} open={open} onOpenChange={setOpen} />}
    </>
  );
}

/** Whether what is drawn stands in a link, which takes the click. */
export const InLinkContext = createContext(false);

/**
 * Where a text shows an image inside a line: what it is called there. One on this computer stands under its block
 * (`withImages`), and one on the web isn't loaded, as that tells its server you read this.
 */
export function ImageInLine({ src = "", alt = "" }: { src?: string; alt?: string }) {
  const inLink = useContext(InLinkContext);
  if (inLink || src === "" || pathOf(src) !== null) return alt || nameOf(src);
  return (
    <a href={src} target="_blank" rel="noreferrer noopener">
      {alt || src}
    </a>
  );
}

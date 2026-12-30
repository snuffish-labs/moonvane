import { createContext, useContext, useEffect, useState } from "react";
import { errorText } from "../error-text.js";
import { safeHref } from "./safe-href.js";
import "./picture.css";

/** Reads a picture in what someone wrote in `organization` through main (the bridge's `items.picture`), as a data URL. */
export const ReadPictures = createContext<((organization: string, src: string) => Promise<string>) | null>(null);

/** The same for the text it is around, whose organization is known. Null names each picture only. */
export const ReadPicture = createContext<((src: string) => Promise<string>) | null>(null);

/** A picture once main has read it. One it can't is named with why, and linked, so opening it is your choice. */
export function Picture({ src = "", alt }: { src?: string; alt?: string }) {
  const read = useContext(ReadPicture);
  const [got, setGot] = useState<{ picture: string } | { error: string } | null>(null);
  useEffect(() => {
    let shown = true;
    setGot(null);
    read?.(src).then(
      (picture) => shown && setGot({ picture }),
      (err: unknown) => shown && setGot({ error: errorText(err) }),
    );
    return () => {
      shown = false;
    };
  }, [read, src]);
  const name = alt || "Picture";
  if (got && "picture" in got) return <img src={got.picture} alt={name} />;
  const href = safeHref(src);
  return (
    <span className="kd-written-picture">
      {got && href ? (
        <a href={href} target="_blank" rel="noreferrer noopener">
          {name}
        </a>
      ) : (
        name
      )}
      {got && `: ${got.error}`}
    </span>
  );
}

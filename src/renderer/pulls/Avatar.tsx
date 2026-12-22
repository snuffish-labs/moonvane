import { createContext, useContext, useEffect, useReducer } from "react";

/** Reads a person's picture by its name: the bridge's `moonvane.pulls.avatar`. Null shows initials only. */
export const ReadAvatar = createContext<((avatar: string) => Promise<string>) | null>(null);

// Kept while the page lives, so a picture doesn't flash its initials each time a row or thread shows again.
const pictures = new Map<string, string>();

/** "AL" for Anna Lind: the first letters of the first two words. */
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

/** A person's picture from Azure DevOps; their initials until it comes, and when there is none. */
export function Avatar({ name, avatar }: { name: string; avatar?: string | undefined }) {
  const read = useContext(ReadAvatar);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const picture = avatar && pictures.get(avatar);
  useEffect(() => {
    if (!read || !avatar || pictures.has(avatar)) return;
    let shown = true;
    read(avatar).then(
      (src) => {
        pictures.set(avatar, src);
        if (shown) redraw();
      },
      // Main has logged why; the initials stay.
      () => undefined,
    );
    return () => {
      shown = false;
    };
  }, [read, avatar]);
  return (
    <span className="kd-pulls-avatar" aria-hidden="true">
      {picture ? <img src={picture} alt="" /> : initials(name)}
    </span>
  );
}

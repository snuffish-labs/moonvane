import type { Inbox } from "@moonvane/azure-devops/protocol";
import { createContext, useContext, useEffect, useReducer } from "react";
import "./avatar.css";

/**
 * Reads a person's picture by its name (the bridge's `moonvane.pulls.avatar`), and the inbox as it is now: a sync
 * replaces it, and a picture that failed is asked for again then. Null shows initials only.
 */
export const ReadAvatar = createContext<{ read: (avatar: string) => Promise<string>; inbox: Inbox } | null>(null);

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
  const { read, inbox } = useContext(ReadAvatar) ?? {};
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const picture = avatar && pictures.get(avatar);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a sync asks again for a picture that failed.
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
  }, [read, avatar, inbox]);
  return (
    <span className="kd-pulls-avatar" aria-hidden="true">
      {picture ? <img src={picture} alt="" /> : initials(name)}
    </span>
  );
}

// What a coordinator's Rules, Notes and Landing hold for one repository each, for every one it works in (decision 0093).

import { type ReactNode, useState } from "react";
import { folderName, shortPath } from "../window/sessions.js";
import "./rules.css";

/** What `folder`, one of `folders`, is called: by its path when another has the same name. */
const calledIn = (folder: string, folders: readonly string[]) =>
  folders.some((one) => one !== folder && folderName(one) === folderName(folder))
    ? shortPath(folder)
    : folderName(folder);

/**
 * `children` for each folder, one under the other, by the folder's `name`. The page's single keys do what they do in one
 * of them, for which `keys` is on: the one you were in last, by focus or a click, and before that the first.
 */
export function PerFolder(props: {
  folders: readonly string[];
  children: (at: { folder: string; name: string; keys: boolean }) => ReactNode;
}) {
  const { folders, children } = props;
  const [last, setLast] = useState<string | null>(null);
  const keysIn = last !== null && folders.includes(last) ? last : folders[0];
  return folders.map((folder) => {
    const name = calledIn(folder, folders);
    return (
      // biome-ignore lint/a11y/useSemanticElements: a fieldset is for a form's fields, and these are cards.
      <div
        key={folder}
        className="kd-per-folder"
        role="group"
        aria-label={name}
        onFocus={() => setLast(folder)}
        onPointerDown={() => setLast(folder)}
      >
        {children({ folder, name, keys: folder === keysIn })}
      </div>
    );
  });
}

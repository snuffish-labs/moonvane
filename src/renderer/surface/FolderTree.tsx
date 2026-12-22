import type { CSSProperties, ReactNode } from "react";
import type { TreeEntry } from "./folder-tree.js";
import { Icon } from "./Icon.js";

/** One folder's entries as a list, with those of the folders in it in lists of their own. */
function Entries(props: {
  entries: readonly TreeEntry[];
  depth: number;
  isCommented: (line: number) => boolean;
  lineButton: (line: number) => ReactNode;
}) {
  const { entries, depth, isCommented, lineButton } = props;
  return (
    <ul
      className="kd-surf-tree"
      aria-label={depth === 0 ? "Folders and files" : undefined}
      style={{ "--depth": depth } as CSSProperties}
    >
      {entries.map((entry) => (
        <li key={entry.line}>
          <div className="kd-surf-tree-row" data-commented={isCommented(entry.line) || undefined}>
            {lineButton(entry.line)}
            <span className="kd-surf-tree-name" data-kind={entry.kind ?? undefined}>
              {entry.kind && <Icon name={entry.kind} />}
              <span>{entry.name}</span>
            </span>
            {entry.note && <span className="kd-surf-tree-note">{entry.note}</span>}
          </div>
          {entry.children.length > 0 && <Entries {...props} entries={entry.children} depth={depth + 1} />}
        </li>
      ))}
    </ul>
  );
}

/** A folder listing drawn as a tree. `lineButton` is what comments on a line, when there is one. */
export function FolderTree(props: {
  entries: readonly TreeEntry[];
  isCommented: (line: number) => boolean;
  lineButton: (line: number) => ReactNode;
}) {
  return <Entries {...props} depth={0} />;
}

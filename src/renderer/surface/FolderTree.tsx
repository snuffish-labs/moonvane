import type { CSSProperties, ReactNode } from "react";
import { entriesIn, type Mark, type TreeEntry } from "./folder-tree.js";
import { Icon } from "./Icon.js";

const MARK_LOOKS: { mark: Mark; icon: string; word: string }[] = [
  { mark: "moved", icon: "arrow-right", word: "Moved" },
  { mark: "new", icon: "plus", word: "New" },
  { mark: "removed", icon: "minus", word: "Removed" },
];

/** How many entries move, come and go; nothing when the listing marks none. */
export function TreeMarks({ entries }: { entries: readonly TreeEntry[] }) {
  const marks = entriesIn(entries).map((entry) => entry.mark);
  if (marks.every((mark) => mark === null)) return null;
  return (
    <p className="kd-surf-tree-marks">
      {MARK_LOOKS.map(({ mark, icon }) => {
        const count = marks.filter((m) => m === mark).length;
        return (
          count > 0 && (
            <span key={mark} data-mark={mark}>
              <Icon name={icon} />
              {count} {mark}
            </span>
          )
        );
      })}
    </p>
  );
}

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
          <div
            className="kd-surf-tree-row"
            data-mark={entry.mark ?? undefined}
            data-commented={isCommented(entry.line) || undefined}
          >
            {lineButton(entry.line)}
            <span className="kd-surf-tree-name" data-kind={entry.kind ?? undefined}>
              {entry.kind && <Icon name={entry.kind} />}
              <span>{entry.name}</span>
            </span>
            {entry.mark && (
              <span className="kd-surf-tree-mark">{MARK_LOOKS.find(({ mark }) => mark === entry.mark)?.word}</span>
            )}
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

import type { FileDiff } from "@moonvane/core";
import { type ReactNode, type RefObject, useState } from "react";
import { FileRow } from "../../ui/components/Diff.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { fuzzyMatches } from "../fuzzy.js";
import { isMac, modKey } from "../keys.js";
import { isGenerated } from "./generated.js";
import { fileMenu, useNote } from "./menus.js";

export const STATUS = { added: "A", deleted: "D", modified: "M", renamed: "M" } as const;

/** The folder a path is in, with its slash; "" for a file at the root. */
const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);

/** Files in their folders, the folders in the order their first file comes. */
function byFolder(files: FileDiff[]): [string, FileDiff[]][] {
  const groups = new Map<string, FileDiff[]>();
  for (const f of files) groups.set(folderOf(f.path), [...(groups.get(folderOf(f.path)) ?? []), f]);
  return [...groups];
}

/**
 * The generated files (decision 0037), folded at the end of a file list; opening it lists them as usual. `open` opens
 * it while the list is filtered, so a match inside it shows.
 */
export function GeneratedGroup({ files, open, children }: { files: FileDiff[]; open?: boolean; children: ReactNode }) {
  if (files.length === 0) return null;
  const lines = files.reduce((n, f) => n + f.added + f.removed, 0);
  return (
    <details className="kd-review-generated" open={open}>
      <summary>
        Generated · {files.length} {files.length === 1 ? "file" : "files"} · {lines.toLocaleString("en")}{" "}
        {lines === 1 ? "line" : "lines"}
        <span className="kd-review-generated-note">Folded, not counted.</span>
      </summary>
      {children}
    </details>
  );
}

type Props = {
  files: FileDiff[];
  isViewed: (f: FileDiff) => boolean;
  isChanged: (f: FileDiff) => boolean;
  onToggleViewed: (f: FileDiff) => void;
  /** A click on a file: go to it in the diffs. */
  onPick: (f: FileDiff) => void;
  /** Opens the file in the editor, as the bridge's `moonvane.review.open` does. */
  onOpen: (f: FileDiff) => Promise<void>;
  /** The filter box, which ⌘P focuses. */
  filter: RefObject<HTMLInputElement | null>;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
};

/**
 * The review's file column (board V-Review): how many are viewed, a filter, and the files by folder with the generated
 * ones folded at the end, with Hide viewed and Group by folder at its foot. A click goes to the file.
 */
export function FileList({ files, isViewed, isChanged, onToggleViewed, onPick, onOpen, filter, mac = isMac() }: Props) {
  const [query, setQuery] = useState("");
  const [hideViewed, setHideViewed] = useState(false);
  const [grouped, setGrouped] = useState(true);
  const { note, copy, open } = useNote();
  const toReview = files.filter((f) => !isGenerated(f));
  const seen = toReview.filter(isViewed).length;
  const added = files.reduce((n, f) => n + f.added, 0);
  const removed = files.reduce((n, f) => n + f.removed, 0);
  const shown = files.filter((f) => fuzzyMatches(query, f.path) && !(hideViewed && isViewed(f)));
  const row = (f: FileDiff) => {
    const name = grouped ? f.path.slice(folderOf(f.path).length) : f.path;
    return (
      <ContextMenu
        key={f.path}
        className="kd-file-menu"
        top={{ kind: "none", label: f.path }}
        groups={fileMenu(f, {
          viewed: isViewed(f),
          onOpen: () => void open(f.path, onOpen(f)),
          onCopy: () => void copy(f.path, f.path),
          onToggleViewed: () => onToggleViewed(f),
        })}
      >
        <FileRow
          status={STATUS[f.status]}
          name={f.oldPath ? `${f.oldPath} → ${name}` : name}
          path={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
          adds={f.added}
          dels={f.removed}
          viewed={isViewed(f)}
          changed={isChanged(f)}
          onToggleViewed={() => onToggleViewed(f)}
          onPick={() => onPick(f)}
        />
      </ContextMenu>
    );
  };

  const listOf = (list: FileDiff[]) =>
    grouped
      ? byFolder(list).map(([folder, inFolder]) => (
          <section key={folder} aria-label={folder || "Top folder"}>
            {folder && <h3 className="kd-review-folder">{folder}</h3>}
            {inFolder.map(row)}
          </section>
        ))
      : list.map(row);

  return (
    <nav className="kd-review-files" aria-label="Changed files">
      <div className="kd-review-files-head">
        <p className="kd-review-progress-line">
          <span>
            {seen} of {toReview.length} viewed
          </span>
          <span className="kd-review-totals">
            <span data-kind="add">+{added}</span> <span data-kind="del">−{removed}</span>
          </span>
        </p>
        <progress className="kd-review-progress" aria-label="Files viewed" value={seen} max={toReview.length} />
        <label className="kd-review-filter">
          <input
            ref={filter}
            type="search"
            aria-label="Filter files"
            placeholder="Filter files"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Kbd keys={modKey(mac, "P")} />
        </label>
      </div>
      <div className="kd-review-files-list">
        {listOf(shown.filter((f) => !isGenerated(f)))}
        <GeneratedGroup files={shown.filter(isGenerated)} open={query !== ""}>
          {listOf(shown.filter(isGenerated))}
        </GeneratedGroup>
        {shown.length === 0 && <p className="kd-review-note">No file matches.</p>}
      </div>
      {note}
      <p className="kd-review-files-foot">
        <button type="button" aria-pressed={hideViewed} onClick={() => setHideViewed(!hideViewed)}>
          Hide viewed
        </button>
        {" · "}
        <button type="button" aria-pressed={grouped} onClick={() => setGrouped(!grouped)}>
          Group by folder
        </button>
      </p>
    </nav>
  );
}

import type { FileDiff } from "@moonvane/core";
import { type RefObject, useState } from "react";
import { ContextMenu } from "../../ui/components/Menu.js";
import { isMac, modKey } from "../keys.js";
import { FileFilter, NoMatch, useFileFilter } from "./FileFilter.js";
import { FileTree } from "./FileTree.js";
import { isGenerated } from "./generated.js";
import { fileMenu, useNote } from "./menus.js";
import { rowsOf, turn } from "./tree.js";

/** How many files are viewed, over a file list: in words, in lines and as a bar. The generated ones aren't in it. */
export function FilesProgress({ files, isViewed }: { files: FileDiff[]; isViewed: (f: FileDiff) => boolean }) {
  const toReview = files.filter((f) => !isGenerated(f));
  const seen = toReview.filter(isViewed).length;
  const added = toReview.reduce((n, f) => n + f.added, 0);
  const removed = toReview.reduce((n, f) => n + f.removed, 0);
  return (
    <>
      <p className="kd-review-progress-line">
        <span>
          {seen} of {toReview.length} viewed
        </span>
        <span className="kd-review-totals">
          <span data-kind="add">+{added}</span> <span data-kind="del">−{removed}</span>
        </span>
      </p>
      <progress className="kd-review-progress" aria-label="Files viewed" value={seen} max={toReview.length} />
    </>
  );
}

type Props = {
  files: FileDiff[];
  /** The path of the file in view in the diffs, which the list marks and follows. */
  here: string | undefined;
  isViewed: (f: FileDiff) => boolean;
  isChanged: (f: FileDiff) => boolean;
  onToggleViewed: (f: FileDiff) => void;
  /** How many comments you have drafted on each file, by path. */
  comments: ReadonlyMap<string, number>;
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
 * The review's file column (board FT-session): how many are viewed, a filter, and the files as a tree with the generated
 * ones folded at its end, with Hide viewed at its foot. A click goes to the file.
 */
export function FileList(props: Props) {
  const {
    files,
    here,
    isViewed,
    isChanged,
    onToggleViewed,
    comments,
    onPick,
    onOpen,
    filter: box,
    mac = isMac(),
  } = props;
  const filter = useFileFilter(files);
  const [hideViewed, setHideViewed] = useState(false);
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const { note, copy, open } = useNote();
  const shown = filter.matches.filter((f) => !(hideViewed && isViewed(f)));
  // While it filters every row is open, so a match shows wherever it is.
  const rows = rowsOf(shown, null, filter.query === "" ? { turned, at: 0 } : null);
  const first = rows.find((row) => row.kind === "file");
  return (
    <nav className="kd-review-files" aria-label="Changed files">
      <div className="kd-review-files-head">
        <FilesProgress files={files} isViewed={isViewed} />
        <FileFilter
          box={box}
          filter={filter}
          files={files}
          kbd={modKey(mac, "P")}
          onEnter={() => first && onPick(first.file)}
        />
      </div>
      <div className="kd-review-files-list">
        <FileTree
          rows={rows}
          query={filter.query}
          here={here}
          onTurn={(row) => {
            if (filter.query === "") setTurned(turn(turned, row.id));
          }}
          isViewed={isViewed}
          isChanged={isChanged}
          onToggleViewed={onToggleViewed}
          comments={comments}
          onPick={onPick}
          around={(f, row) => (
            <ContextMenu
              className="kd-file-menu"
              top={{ kind: "none", label: f.path }}
              groups={fileMenu(f, {
                viewed: isViewed(f),
                onOpen: () => void open(f.path, onOpen(f)),
                onCopy: () => void copy(f.path, f.path),
                onToggleViewed: () => onToggleViewed(f),
              })}
            >
              {row}
            </ContextMenu>
          )}
        />
        <NoMatch filter={filter} />
        {filter.matches.length > 0 && shown.length === 0 && (
          <p className="kd-review-note">{filter.query === "" ? "Every file is viewed." : "Every match is viewed."}</p>
        )}
      </div>
      {note}
      <p className="kd-review-files-foot">
        <button type="button" aria-pressed={hideViewed} onClick={() => setHideViewed(!hideViewed)}>
          Hide viewed
        </button>
      </p>
    </nav>
  );
}

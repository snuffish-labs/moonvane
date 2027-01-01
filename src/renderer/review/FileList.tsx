import type { FileDiff } from "@moonvane/core";
import { type ReactNode, type RefObject, useState } from "react";
import { ContextMenu } from "../../ui/components/Menu.js";
import { useKeys } from "../bound-keys.js";
import { HelpMark } from "../help/HelpMark.js";
import type { HelpPart } from "../help/parts.js";
import { FileFilter, NoMatch, useFileFilter } from "./FileFilter.js";
import { FileTree } from "./FileTree.js";
import { isGenerated } from "./generated.js";
import { fileMenu, useNote } from "./menus.js";
import { filesUnder, rowsOf, turn, turnAll } from "./tree.js";

/** How many files are viewed, over a file list: in words, in lines and as a bar. The generated ones aren't in it. */
export function FilesProgress(props: { files: FileDiff[]; isViewed: (f: FileDiff) => boolean; help: HelpPart }) {
  const { files, isViewed, help } = props;
  const toReview = files.filter((f) => !isGenerated(f));
  const seen = toReview.filter(isViewed).length;
  const added = toReview.reduce((n, f) => n + f.added, 0);
  const removed = toReview.reduce((n, f) => n + f.removed, 0);
  return (
    <>
      <p className="kd-review-progress-line">
        <span>
          {seen} of {toReview.length} viewed
          <HelpMark part={help} />
        </span>
        <span className="kd-review-totals">
          <span data-kind="add">+{added}</span> <span data-kind="del">−{removed}</span>
        </span>
      </p>
      <progress className="kd-review-progress" aria-label="Files viewed" value={seen} max={toReview.length} />
    </>
  );
}

/** The foot of a file list: Hide viewed, and every folder folded or open at once. */
export function ListFoot(props: { hideViewed: boolean; onHideViewed: () => void; onFoldAll: (fold: boolean) => void }) {
  const { hideViewed, onHideViewed, onFoldAll } = props;
  return (
    <p className="kd-review-files-foot">
      <button type="button" aria-pressed={hideViewed} onClick={onHideViewed}>
        Hide viewed
      </button>
      ·
      <button type="button" onClick={() => onFoldAll(true)}>
        Fold all
      </button>
      ·
      <button type="button" onClick={() => onFoldAll(false)}>
        Unfold all
      </button>
    </p>
  );
}

type Props = {
  files: FileDiff[];
  /** The path of the file in view in the diffs, which the list marks and follows. */
  here: string | undefined;
  isViewed: (f: FileDiff) => boolean;
  isChanged: (f: FileDiff) => boolean;
  onToggleViewed: (f: FileDiff) => void;
  onMarkAll: (files: FileDiff[], on: boolean) => void;
  /** How many comments you have drafted on each file, by path. */
  comments: ReadonlyMap<string, number>;
  /** A click on a file: go to it in the diffs. */
  onPick: (f: FileDiff) => void;
  /** Opens the file in the editor, as the bridge's `moonvane.review.openChange` does; none where no folder has the file. */
  onOpen?: (f: FileDiff) => Promise<void>;
  /** The filter box, which the review's keys focus. */
  filter: RefObject<HTMLInputElement | null>;
  /** The switch to what else can stand in the list's place, at its top; none where there is nothing else. */
  order?: ReactNode;
};

/**
 * The review's file column (board FT-session): how many are viewed, a filter, and the files as a tree with the generated
 * ones folded at its end, with Hide viewed and Fold all at its foot. A click goes to the file.
 */
export function FileList(props: Props) {
  const {
    files,
    here,
    isViewed,
    isChanged,
    onToggleViewed,
    onMarkAll,
    comments,
    onPick,
    onOpen,
    filter: box,
    order,
  } = props;
  const chips = useKeys();
  const filter = useFileFilter(files);
  const [hideViewed, setHideViewed] = useState(false);
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const { note, copy, open } = useNote();
  // While it filters every row is open, so a match shows wherever it is.
  const folds = filter.query === "" ? { turned, at: 0 } : null;
  const rows = rowsOf(filter.matches, null, folds, hideViewed ? isViewed : undefined);
  const first = rows.find((row) => row.kind === "file");
  return (
    <nav className="kd-review-files" aria-label="Changed files">
      <div className="kd-review-files-head">
        {order}
        <FilesProgress files={files} isViewed={isViewed} help="session-review.files" />
        <FileFilter box={box} filter={filter} files={files} onEnter={() => first && onPick(first.file)} />
      </div>
      <div className="kd-review-files-list">
        <FileTree
          rows={rows}
          query={filter.query}
          here={here}
          filesIn={filesUnder(files, null)}
          onTurn={(row) => {
            if (filter.query === "") setTurned(turn(turned, row.id));
          }}
          isViewed={isViewed}
          isChanged={isChanged}
          onToggleViewed={onToggleViewed}
          onMarkAll={onMarkAll}
          comments={comments}
          onPick={onPick}
          onCopy={(path) => void copy(path, path)}
          around={(f, row) => (
            <ContextMenu
              className="kd-file-menu"
              top={{ kind: "none", label: f.path }}
              groups={fileMenu(f, chips, {
                viewed: isViewed(f),
                onOpen: onOpen && (() => void open(f.path, onOpen(f))),
                onCopy: () => void copy(f.path, f.path),
                onToggleViewed: () => onToggleViewed(f),
              })}
            >
              {row}
            </ContextMenu>
          )}
        />
        <NoMatch filter={filter} />
        {filter.matches.length > 0 && rows.length === 0 && (
          <p className="kd-review-note">{filter.query === "" ? "Every file is viewed." : "Every match is viewed."}</p>
        )}
      </div>
      {note}
      <ListFoot
        hideViewed={hideViewed}
        onHideViewed={() => setHideViewed(!hideViewed)}
        onFoldAll={(fold) => {
          if (filter.query === "") setTurned(turnAll(turned, fold, files, null));
        }}
      />
    </nav>
  );
}

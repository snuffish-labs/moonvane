import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { useKeys } from "../bound-keys.js";
import { FileFilter, type Filter, NoMatch } from "../review/FileFilter.js";
import { FilesProgress, ListFoot } from "../review/FileList.js";
import { FileTree } from "../review/FileTree.js";
import { fileMenu, useNote } from "../review/menus.js";
import { filesUnder, type ListChapter, rowsOf } from "../review/tree.js";
import type { Asked } from "../review/tree-focus.js";
import { hasSoFar, listChapters } from "./by-claude.js";
import { openThere } from "./host.js";

type Props = {
  pull: InboxPull;
  /** The files shown, in the order of the list. */
  files: FileDiff[];
  /** What `files` is filtered by, kept in the review so it lasts while the list is hidden or moves. */
  filter: Filter;
  /** The path of the file in view in the diffs, which the list marks and follows. */
  here: string | undefined;
  /** Claude's chapters while the list goes by its suggested order; null while it goes by folder. */
  chapters: readonly ListChapter[] | null;
  onFolders: (folders: boolean) => void;
  /** The rows you turned, by id: folders folded, the generated files opened (see `Folds`). */
  turned: ReadonlySet<string>;
  onTurn: (id: string) => void;
  /** Folds every folder, or opens them all. */
  onFoldAll: (fold: boolean) => void;
  /** The list leaves out the files you have viewed. */
  hideViewed: boolean;
  onHideViewed: () => void;
  /** The open chapter, by index: it is expanded, and the others fold. Null while you have folded it. */
  at: number | null;
  onAt: (at: number | null) => void;
  /** The chapter a key goes to, whose row the list shows. */
  asked: Asked | null;
  isViewed: (f: FileDiff) => boolean;
  isChanged: (f: FileDiff) => boolean;
  onToggle: (f: FileDiff) => void;
  onMarkAll: (files: FileDiff[], on: boolean) => void;
  /** The files Claude has a suggested comment on that is still to add or discard. */
  suggested: ReadonlySet<string>;
  /** How many comments are on each file, by path: your drafts and the open threads. */
  comments: ReadonlyMap<string, number>;
  /** What narrowed the files (a chapter, two pushes), and the way back to all of them. */
  narrowed: { label: string; onAll: () => void } | null;
  /** A click on a file: go to it in the diffs. */
  onPick: (path: string) => void;
  /** The chapter you are in, where there is no context rail to hold it: in a narrow review. */
  chapter: ReactNode;
  /** Ask Claude about this PR, at the column's foot; below 960px it is a sheet of its own. */
  ask: ReactNode;
  /** What review skills found (plan RV2): how many, and the list of them, which takes the files' place while it is `on`. */
  findings: { count: number; on: boolean; onShow: () => void; list: (order: ReactNode) => ReactNode } | null;
  /** Opens a file in the editor; undefined without a checkout of the repository. */
  openFile: ((path: string, line: number | null) => void) | undefined;
};

/**
 * The review's left column (boards FT-suggested and FT-folders): how many files you have viewed, a filter, and the file
 * tree, under Claude's chapters or by folder. A click goes to the file.
 */
export function Walkthrough(props: Props) {
  const chips = useKeys();
  const { note, copy } = useNote();
  const { here, onFoldAll, hideViewed, onHideViewed, onMarkAll, filter } = props;
  const { pull, files, chapters, onFolders, turned, onTurn, at, onAt, isViewed, isChanged, onToggle } = props;
  const { suggested, comments, narrowed, onPick, chapter, asked, ask, findings, openFile } = props;
  const read = hasSoFar(pull.firstRead);
  // While it filters every row is open, so a match shows wherever it is.
  const folds = filter.query === "" ? { turned, at } : null;
  const listed = listChapters(pull.firstRead, chapters, files);
  const rows = rowsOf(filter.matches, listed, folds, hideViewed ? isViewed : undefined);
  const first = rows.find((row) => row.kind === "file");
  const isOn = findings?.on === true;
  const order = (read || findings) && (
    <fieldset className="kd-review-scopes kd-pull-walk-order">
      <legend className="kd-sr-only">Order of the files</legend>
      {read && (
        <button
          type="button"
          className="kd-review-scope"
          aria-pressed={chapters !== null && !isOn}
          title="In the order Claude suggests reading them"
          onClick={() => onFolders(false)}
        >
          <Spark size={12} />
          Suggested
          {!findings && <Kbd keys={chips("pull.chapter")} />}
        </button>
      )}
      <button
        type="button"
        className="kd-review-scope"
        aria-pressed={chapters === null && !isOn}
        onClick={() => onFolders(true)}
      >
        Folders
      </button>
      {findings && (
        <button type="button" className="kd-review-scope" aria-pressed={isOn} onClick={findings.onShow}>
          Findings {findings.count}
        </button>
      )}
    </fieldset>
  );
  const foot = (
    <div className="kd-pull-walk-foot">
      <a className="kd-button" data-variant="quiet" href={pull.url} target="_blank" rel="noreferrer">
        {openThere(pull)} ↗
      </a>
      {ask}
    </div>
  );
  if (findings?.on)
    return (
      <nav className="kd-review-files kd-pull-walk" aria-label="Findings">
        {findings.list(order)}
        {foot}
      </nav>
    );
  return (
    <nav className="kd-review-files kd-pull-walk" aria-label="Changed files">
      <div className="kd-review-files-head">
        {order}
        {narrowed && (
          <p className="kd-pull-walk-chapter">
            {narrowed.label}
            <Button variant="quiet" onClick={narrowed.onAll}>
              All files
            </Button>
          </p>
        )}
        <FilesProgress files={files} isViewed={isViewed} help="review.files" />
        <FileFilter filter={filter} files={files} onEnter={() => first && onPick(first.file.path)} />
      </div>
      {/* Not in the list, whose scroll is reckoned from its first row. */}
      {filter.query === "" && chapter}
      <div className="kd-review-files-list">
        <FileTree
          // Another order or a chapter alone is another list, so it opens on the file in view.
          key={`${chapters ? "suggested" : "folders"} ${narrowed?.label}`}
          rows={rows}
          query={filter.query}
          here={here}
          filesIn={filesUnder(files, chapters)}
          onTurn={(row) => {
            if (filter.query !== "") return;
            if (row.kind === "chapter") onAt(row.open ? null : row.at);
            else onTurn(row.id);
          }}
          isViewed={isViewed}
          isChanged={isChanged}
          onToggleViewed={onToggle}
          onMarkAll={onMarkAll}
          onPick={(f) => onPick(f.path)}
          suggested={suggested}
          comments={comments}
          asked={asked}
          onCopy={(path) => void copy(path, path)}
          why={new Map(read?.order.map((o) => [o.path, o.why]))}
          around={(f, row) => (
            <ContextMenu
              className="kd-file-menu"
              top={{ kind: "none", label: f.path }}
              groups={fileMenu(f, chips, {
                viewed: isViewed(f),
                onOpen: openFile ? () => openFile(f.path, null) : undefined,
                onCopy: () => void copy(f.path, f.path),
                onToggleViewed: () => onToggle(f),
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
        onHideViewed={onHideViewed}
        onFoldAll={(fold) => {
          if (filter.query === "") onFoldAll(fold);
        }}
      />
      {foot}
    </nav>
  );
}

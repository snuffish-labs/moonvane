import type { FileDiff } from "@moonvane/core";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { CutName } from "../../ui/components/CutName.js";
import { FileCounts, FileMarks, FileRow, marksSay, ViewedRing } from "../../ui/components/Diff.js";
import { Chevron } from "../list/ListGroup.js";
import { foundInFolder, foundInName } from "./filter.js";
import { branchOf, type Holder, type Row } from "./tree.js";
import { useTreeFocus } from "./tree-focus.js";
import { placesOf } from "./tree-keys.js";
import { rowOf, useKeptInSight } from "./tree-mark.js";
import "./file-tree.css";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

const sum = (files: FileDiff[], of: (f: FileDiff) => number) => files.reduce((n, f) => n + of(f), 0);

/** What the generated files' row says (decision 0037). */
function generatedLine(files: FileDiff[]): string {
  const lines = sum(files, (f) => f.added + f.removed);
  const plural = (n: number, one: string) => `${n.toLocaleString("en")} ${n === 1 ? one : `${one}s`}`;
  return `Generated · ${plural(files.length, "file")} · ${plural(lines, "line")}`;
}

/** What a row that holds others says, and what stands at its end. */
function headOf(row: Holder, query: string): { says: ReactNode; title?: string; end?: string } {
  if (row.kind === "folder") {
    const { name, path } = row.folder;
    // The folder its files are in stays; the ones over it give way.
    return {
      says: <CutName name={name} cut={name.lastIndexOf("/") + 1} found={foundInFolder(query, row.folder)} />,
      title: path,
    };
  }
  if (row.kind === "generated")
    return {
      says: <span className="kd-tree-name">{generatedLine(row.files)}</span>,
      title: "Folded, not counted.",
    };
  const { minutes } = row.chapter;
  return {
    says: <span className="kd-tree-name">{chapterName(row)}</span>,
    end: minutes > 0 ? `${minutes} min` : "skim",
  };
}

const chapterName = ({ at, chapter }: Extract<Row, { kind: "chapter" }>) => `${at + 1} · ${chapter.title}`;

const said = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(", ");

/** The lines files add and take away, in words; a 0 isn't said. */
function linesSay(files: FileDiff[]): string {
  const [added, removed] = [sum(files, (f) => f.added), sum(files, (f) => f.removed)];
  return said(added > 0 && `${added} added`, removed > 0 && `${removed} removed`);
}

type Props = {
  rows: Row[];
  /** What the list is filtered by, "" for nothing: its letters are marked in the names. */
  query: string;
  /**
   * The path of the file in view in the diffs: its row is marked, or the folded one that holds it, and the guide of the
   * folder it is in is stronger.
   */
  here: string | undefined;
  /** All that is in a row that holds others, for its sum and its ring, also what the list leaves out (`filesUnder`). */
  filesIn: (row: Holder) => FileDiff[];
  /** A press on a row that holds others: open or fold it. */
  onTurn: (row: Holder) => void;
  isViewed: (f: FileDiff) => boolean;
  isChanged: (f: FileDiff) => boolean;
  onToggleViewed: (f: FileDiff) => void;
  /** A press on the ring of a folder or a chapter: mark all it holds as viewed, or not. */
  onMarkAll: (files: FileDiff[], on: boolean) => void;
  /** A click on a file: go to it in the diffs. */
  onPick: (f: FileDiff) => void;
  /** The files Claude suggests a comment on. */
  suggested?: ReadonlySet<string>;
  /** How many comments are on each file, by path: your drafts, and a pull request's open threads. */
  comments: ReadonlyMap<string, number>;
  /** Why Claude put a file where it is, for the row's hover. */
  why?: ReadonlyMap<string, string>;
  /** What goes around a file's row, such as its right-click menu. */
  around?: (f: FileDiff, row: ReactNode) => ReactNode;
};

/**
 * A review's files as a file explorer shows them (boards FT-session and FT-folders), the same in a session's review and
 * a pull request's: one flat list of rows of one height, each as far in as its depth says. The list follows the file
 * in view, and the arrow keys walk it without moving the diffs.
 */
export function FileTree(props: Props) {
  const { rows, query, here, filesIn, onTurn, isViewed, isChanged, onToggleViewed, onMarkAll, onPick } = props;
  const { suggested, comments, why, around } = props;
  const branch = branchOf(rows, here);
  const list = useRef<HTMLDivElement>(null);
  const at = rowOf(rows, here);
  useKeptInSight(list, at, here);
  const places = placesOf(rows);
  /** Marks all a row holds as viewed, or takes that back once all of it is. */
  const markAll = (row: Holder) => {
    const files = filesIn(row);
    onMarkAll(files, !files.every(isViewed));
  };
  const { stop, keys } = useTreeFocus({ list, rows, at, here, folds: query === "" }, (step, row) => {
    if (row.kind === "file") (step === "mark" ? onToggleViewed : onPick)(row.file);
    else if (step === "turn") onTurn(row);
    // The generated files aren't counted, so they have no mark of their own.
    else if (row.kind !== "generated") markAll(row);
  });
  const file = (f: FileDiff) => {
    const path = f.oldPath ? `${f.oldPath} → ${f.path}` : f.path;
    const because = why?.get(f.path);
    const row = (
      <FileRow
        status={f.status}
        name={nameOf(f.path)}
        found={foundInName(query, f.path) ?? undefined}
        oldName={f.oldPath && nameOf(f.oldPath)}
        path={f.path}
        title={because ? `${path}: ${because}` : path}
        adds={f.added}
        dels={f.removed}
        viewed={isViewed(f)}
        changed={isChanged(f)}
        suggested={suggested?.has(f.path)}
        comments={comments.get(f.path) ?? 0}
        onToggleViewed={() => onToggleViewed(f)}
        onPick={() => onPick(f)}
      />
    );
    return around ? around(f, row) : row;
  };
  const marksOf = (files: FileDiff[]) => ({
    suggested: files.some((f) => suggested?.has(f.path)),
    comments: sum(files, (f) => comments.get(f.path) ?? 0),
  });
  /** The sum of what a folded row holds. A chapter's lines aren't counted: its minutes say how long it is. */
  const held = (row: Holder) => {
    const files = filesIn(row);
    return (
      <>
        <FileMarks {...marksOf(files)} />
        {row.kind === "folder" && <FileCounts adds={sum(files, (f) => f.added)} dels={sum(files, (f) => f.removed)} />}
      </>
    );
  };
  const ring = (row: Exclude<Holder, { kind: "generated" }>) => {
    const files = filesIn(row);
    const seen = files.filter(isViewed).length;
    const all = seen === files.length;
    return (
      <ViewedRing
        label={`All viewed in ${row.kind === "folder" ? row.folder.path : chapterName(row)}`}
        title={`${seen} of ${files.length} viewed. ${all ? "Mark them as not viewed" : "Mark them all as viewed"}`}
        state={all ? "done" : "idle"}
        partly={seen > 0 && !all}
        size={row.kind === "folder" ? 12 : 14}
        onToggle={() => markAll(row)}
      />
    );
  };
  const holder = (row: Holder) => {
    const { says, title, end } = headOf(row, query);
    return (
      <>
        <button
          type="button"
          className="kd-tree-head"
          tabIndex={-1}
          title={title}
          aria-expanded={row.open}
          onClick={() => onTurn(row)}
        >
          <Chevron open={row.open} />
          {says}
          {!row.open && row.kind !== "generated" && held(row)}
          {end && <span className="kd-tree-end">{end}</span>}
        </button>
        {row.kind !== "generated" && ring(row)}
      </>
    );
  };
  /** A row in words: a screen reader in the tree reads this, and not what is in the row. */
  const labelOf = (row: Row) => {
    if (row.kind === "generated") return generatedLine(row.files);
    if (row.kind === "file") {
      const { path, oldPath, status } = row.file;
      const change = oldPath ? `${status} from ${oldPath}` : status;
      const seen = isViewed(row.file) ? "viewed" : isChanged(row.file) && "changed since you viewed it";
      return said(path, change, seen, marksSay(marksOf([row.file])), linesSay([row.file]), why?.get(path));
    }
    const files = filesIn(row);
    const seen = `${files.filter(isViewed).length} of ${files.length} viewed`;
    const marks = !row.open && marksSay(marksOf(files));
    if (row.kind === "folder") return said(row.folder.path, "folder", seen, marks, !row.open && linesSay(files));
    return said(chapterName(row), "chapter", headOf(row, query).end, seen, marks);
  };
  return (
    // The mark is the list's own, at its row's place, so it can glide from one row to the next.
    <div
      ref={list}
      className="kd-tree"
      data-marked={at >= 0 || undefined}
      role="tree"
      aria-label="Files"
      style={{ "--here": at } as CSSProperties}
      {...keys}
    >
      {rows.map((row, i) => (
        <div
          key={row.id}
          className="kd-tree-row"
          data-kind={row.kind}
          data-here={i === at || undefined}
          role="treeitem"
          tabIndex={i === stop ? 0 : -1}
          aria-label={labelOf(row)}
          aria-level={row.depth + 1}
          aria-posinset={places[i]?.place}
          aria-setsize={places[i]?.of}
          aria-expanded={row.kind === "file" ? undefined : row.open}
          aria-current={i === at || undefined}
          data-branch={(branch && i >= branch.from && i <= branch.to) || undefined}
          style={{ "--depth": row.depth, "--branch": branch?.depth } as CSSProperties}
        >
          {row.kind === "file" ? file(row.file) : holder(row)}
        </div>
      ))}
    </div>
  );
}

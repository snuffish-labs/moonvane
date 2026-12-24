import type { FileDiff } from "@moonvane/core";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { CutName } from "../../ui/components/CutName.js";
import { FileCounts, FileMarks, FileRow, ViewedRing } from "../../ui/components/Diff.js";
import { Chevron } from "../list/ListGroup.js";
import { foundInFolder, foundInName } from "./filter.js";
import { branchOf, type Holder, type Row } from "./tree.js";
import { useFocusKept } from "./tree-focus.js";
import { rowOf, useKeptInSight } from "./tree-mark.js";
import "./file-tree.css";

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** What the generated files' row says (decision 0037). */
function generatedLine(files: FileDiff[]): string {
  const lines = files.reduce((n, f) => n + f.added + f.removed, 0);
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
 * in view.
 */
export function FileTree(props: Props) {
  const { rows, query, here, filesIn, onTurn, isViewed, isChanged, onToggleViewed, onMarkAll, onPick } = props;
  const { suggested, comments, why, around } = props;
  const branch = branchOf(rows, here);
  const focus = useFocusKept(here);
  const list = useRef<HTMLUListElement>(null);
  const at = rowOf(rows, here);
  useKeptInSight(list, at, here);
  const file = (f: FileDiff, current: boolean) => {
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
        current={current}
        comments={comments.get(f.path) ?? 0}
        onToggleViewed={() => onToggleViewed(f)}
        onPick={() => onPick(f)}
      />
    );
    return around ? around(f, row) : row;
  };
  /** The sum of what a folded row holds. A chapter's lines aren't counted: its minutes say how long it is. */
  const held = (row: Holder) => {
    const files = filesIn(row);
    const sum = (of: (f: FileDiff) => number) => files.reduce((n, f) => n + of(f), 0);
    return (
      <>
        <FileMarks
          suggested={files.some((f) => suggested?.has(f.path))}
          comments={sum((f) => comments.get(f.path) ?? 0)}
        />
        {row.kind === "folder" && <FileCounts adds={sum((f) => f.added)} dels={sum((f) => f.removed)} />}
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
        onToggle={() => onMarkAll(files, !all)}
      />
    );
  };
  const holder = (row: Holder, current: boolean) => {
    const { says, title, end } = headOf(row, query);
    return (
      <>
        <button
          type="button"
          className="kd-tree-head"
          title={title}
          aria-expanded={row.open}
          aria-current={current || undefined}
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
  return (
    // The mark is the list's own, at its row's place, so it can glide from one row to the next.
    <ul
      ref={list}
      className="kd-tree"
      data-marked={at >= 0 || undefined}
      style={{ "--here": at } as CSSProperties}
      {...focus}
    >
      {rows.map((row, i) => (
        <li
          key={row.id}
          className="kd-tree-row"
          data-kind={row.kind}
          // ⇧C, ]] and [[ go to it.
          data-chapter={row.kind === "chapter" ? row.at : undefined}
          data-here={i === at || undefined}
          // On the row, so V finds the file from its viewed box as well as from its name.
          data-path={row.kind === "file" ? row.file.path : undefined}
          data-branch={(branch && i >= branch.from && i <= branch.to) || undefined}
          style={{ "--depth": row.depth, "--branch": branch?.depth } as CSSProperties}
        >
          {row.kind === "file" ? file(row.file, i === at) : holder(row, i === at)}
        </li>
      ))}
    </ul>
  );
}

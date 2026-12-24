import type { FileDiff } from "@moonvane/core";
import { type CSSProperties, type ReactNode, useRef } from "react";
import { CutName } from "../../ui/components/CutName.js";
import { FileRow } from "../../ui/components/Diff.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { Chevron } from "../list/ListGroup.js";
import { foundInFolder, foundInName } from "./filter.js";
import type { Holder, Row } from "./tree.js";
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
function headOf(
  row: Holder,
  query: string,
  isViewed: (f: FileDiff) => boolean,
): { says: ReactNode; title?: string; end?: string } {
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
  const { title, minutes } = row.chapter;
  return {
    says: (
      <>
        <StatusRing state={row.files.every(isViewed) ? "done" : "idle"} size={14} />
        <span className="kd-tree-name">
          {row.at + 1} · {title}
        </span>
      </>
    ),
    end: minutes > 0 ? `${minutes} min` : "skim",
  };
}

type Props = {
  rows: Row[];
  /** What the list is filtered by, "" for nothing: its letters are marked in the names. */
  query: string;
  /** The path of the file in view in the diffs: its row is marked, or the folded one that holds it. */
  here: string | undefined;
  /** A press on a row that holds others: open or fold it. */
  onTurn: (row: Holder) => void;
  isViewed: (f: FileDiff) => boolean;
  isChanged: (f: FileDiff) => boolean;
  onToggleViewed: (f: FileDiff) => void;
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
  const { rows, query, here, onTurn, isViewed, isChanged, onToggleViewed, onPick, suggested, comments, why, around } =
    props;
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
  const holder = (row: Holder, current: boolean) => {
    const { says, title, end } = headOf(row, query, isViewed);
    return (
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
        {end && <span className="kd-tree-end">{end}</span>}
      </button>
    );
  };
  return (
    // The mark is the list's own, at its row's place, so it can glide from one row to the next.
    <ul ref={list} className="kd-tree" data-marked={at >= 0 || undefined} style={{ "--here": at } as CSSProperties}>
      {rows.map((row, i) => (
        <li
          key={row.id}
          className="kd-tree-row"
          data-kind={row.kind}
          data-here={i === at || undefined}
          // On the row, so V finds the file from its viewed box as well as from its name.
          data-path={row.kind === "file" ? row.file.path : undefined}
          style={{ "--depth": row.depth } as CSSProperties}
        >
          {row.kind === "file" ? file(row.file, i === at) : holder(row, i === at)}
        </li>
      ))}
    </ul>
  );
}

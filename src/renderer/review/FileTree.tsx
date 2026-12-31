import type { FileDiff } from "@moonvane/core";
import { type CSSProperties, memo, type ReactNode, useId, useMemo, useRef } from "react";
import { CutName } from "../../ui/components/CutName.js";
import { FileMarks, FileRow, marksInWords, ViewedRing } from "../../ui/components/Diff.js";
import { FileCounts } from "../../ui/components/FileCounts.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { useKeys } from "../bound-keys.js";
import { Chevron } from "../list/ListGroup.js";
import { foundInFolder, foundInName } from "./filter.js";
import { ScrolledPath } from "./ScrolledPath.js";
import { branchOf, chapterName, type Holder, isHolder, type Row } from "./tree.js";
import { useDrawn } from "./tree-drawn.js";
import { type Asked, useTreeFocus } from "./tree-focus.js";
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

/** What names a row that holds others, such as its menu. */
function nameOfHolder(row: Holder): string {
  if (row.kind === "folder") return row.folder.path;
  if (row.kind === "generated") return generatedLine(row.files);
  return row.kind === "whose" ? row.title : chapterName(row);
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
  if (row.kind === "whose") return { says: <span className="kd-tree-name">{row.title}</span> };
  const { minutes } = row.chapter;
  return {
    says: <span className="kd-tree-name">{chapterName(row)}</span>,
    end: minutes > 0 ? `${minutes} min` : "skim",
  };
}

/** What a row's ring and signs say to a screen reader, which reads a tree's rows and not what is in them. */
const say = (checked: boolean | "mixed", ...words: string[]) => ({
  "aria-checked": checked,
  "aria-description": words.filter(Boolean).join(". "),
});

/** What a chapter's row says about Claude's read of it. */
const byClaude = (row: Holder): string[] =>
  row.kind === "chapter" ? [row.chapter.at ? `Claude: ${row.chapter.at}` : "", row.chapter.said?.text ?? ""] : [];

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
  suggested?: ReadonlySet<string> | undefined;
  /** How many comments are on each file, by path: your drafts, and a pull request's open threads. */
  comments: ReadonlyMap<string, number>;
  /** Why Claude put a file where it is, for the row's hover. */
  why?: ReadonlyMap<string, string> | undefined;
  /** The chapter ⇧C, ]] or [[ goes to, for one draw. */
  asked?: Asked | null;
  /** Copy path in a folder's menu. */
  onCopy: (path: string) => void;
  /** What goes around a file's row, such as its right-click menu. */
  around?: ((f: FileDiff, row: ReactNode) => ReactNode) | undefined;
};

/** Marks all a row holds as viewed, or takes that back once all of it is. */
function markAll({ filesIn, isViewed, onMarkAll }: Pick<Props, "filesIn" | "isViewed" | "onMarkAll">, row: Holder) {
  const files = filesIn(row);
  onMarkAll(files, !files.every(isViewed));
}

type RowProps = Omit<Props, "rows" | "here" | "asked"> & {
  row: Exclude<Row, { kind: "said" }>;
  /** Its place in the whole list, which has more rows than are drawn. */
  at: number;
  /** The id of what the row says, which names it. */
  id: string;
  /** Its place among the rows of the one that holds it, from 1, and how many those are. */
  place: number | undefined;
  of: number | undefined;
  /** It has the mark of the file in view. */
  marked: boolean;
  /** Tab stops at it. */
  stop: boolean;
  /** How deep the folder of the file in view is, for a row beside that file. */
  branch: number | undefined;
};

/** One row. It is drawn again only when something about it changes, so a step of the keys draws two of them. */
const TreeRow = memo(function TreeRow(props: RowProps) {
  const { row, at, id, place, of, marked, stop, branch } = props;
  const { query, filesIn, onTurn, isViewed, isChanged, onToggleViewed, onPick } = props;
  const { suggested, comments, why, onCopy, around } = props;
  const chips = useKeys();
  const titleOf = (f: FileDiff) => {
    const path = f.oldPath ? `${f.oldPath} → ${f.path}` : f.path;
    const because = why?.get(f.path);
    return because ? `${path}: ${because}` : path;
  };
  const file = (f: FileDiff) => {
    const row = (
      <FileRow
        id={id}
        status={f.status}
        name={nameOf(f.path)}
        found={foundInName(query, f.path) ?? undefined}
        oldName={f.oldPath && nameOf(f.oldPath)}
        path={f.path}
        title={titleOf(f)}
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
  const ring = (row: Exclude<Holder, { kind: "generated" | "whose" }>) => {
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
        onToggle={() => markAll(props, row)}
      />
    );
  };
  const holder = (row: Holder) => {
    const { says, title, end } = headOf(row, query);
    return (
      <>
        <button
          type="button"
          id={id}
          className="kd-tree-head"
          tabIndex={-1}
          title={title}
          aria-expanded={row.open}
          onClick={() => onTurn(row)}
        >
          <Chevron open={row.open} />
          {says}
          {!row.open && row.kind !== "generated" && held(row)}
          {row.kind === "chapter" && row.chapter.at && (
            <span className="kd-tree-at">
              <Spark size={12} />
              {row.chapter.at}
            </span>
          )}
          {end && <span className="kd-tree-end">{end}</span>}
        </button>
        {row.kind !== "generated" && row.kind !== "whose" && ring(row)}
      </>
    );
  };
  /** The right-click menu of a row that holds others: what a press on it, its ring and Copy path do. */
  const menuOf = (row: Holder): MenuAction[][] => {
    const ways: MenuAction[] = [];
    // While it filters every row stays open.
    if (query === "") ways.push({ label: row.open ? "Fold" : "Unfold", onSelect: () => onTurn(row) });
    if (row.kind === "folder")
      ways.push({ label: "Copy path", onSelect: () => onCopy(row.folder.path.replace(/\/$/, "")) });
    const groups = ways.length > 0 ? [ways] : [];
    if (row.kind === "folder" || row.kind === "chapter")
      groups.push([
        {
          label: filesIn(row).every(isViewed) ? "Mark all not viewed" : "Mark all viewed",
          keys: chips("review.viewed"),
          onSelect: () => markAll(props, row),
        },
      ]);
    return groups;
  };
  const saidOf = (row: RowProps["row"]) => {
    if (row.kind === "generated") return {};
    if (row.kind === "file") {
      const { status } = row.file;
      const viewed = isViewed(row.file);
      const seen = viewed ? "Viewed" : isChanged(row.file) ? "Changed since you viewed it" : "Not viewed";
      const change = `${status.charAt(0).toUpperCase()}${status.slice(1)}`;
      return say(viewed, marksInWords(marksOf([row.file])), change, seen, titleOf(row.file));
    }
    const files = filesIn(row);
    const seen = files.filter(isViewed).length;
    const checked = seen === files.length || (seen > 0 && "mixed");
    return say(
      checked,
      row.open ? "" : marksInWords(marksOf(files)),
      `${seen} of ${files.length} viewed`,
      ...byClaude(row),
    );
  };
  const area = {
    className: "kd-tree-row",
    "data-kind": row.kind,
    "data-at": at,
    "data-here": marked || undefined,
    role: "treeitem",
    tabIndex: stop ? 0 : -1,
    "aria-labelledby": id,
    ...saidOf(row),
    "aria-level": row.depth + 1,
    "aria-posinset": place,
    "aria-setsize": of,
    "aria-expanded": row.kind === "file" ? undefined : row.open,
    "aria-current": marked || undefined,
    "data-branch": branch !== undefined || undefined,
    style: { "--at": at, "--depth": row.depth, "--branch": branch } as CSSProperties,
  };
  if (row.kind === "file") return <div {...area}>{file(row.file)}</div>;
  const groups = menuOf(row);
  if (groups.length === 0) return <div {...area}>{holder(row)}</div>;
  return (
    <ContextMenu {...area} top={{ kind: "none", label: nameOfHolder(row) }} groups={groups}>
      {holder(row)}
    </ContextMenu>
  );
});

/** What Claude didn't read in the chapter over it. The chapter's own row says it to a screen reader. */
function SaidRow({ row, at }: { row: Extract<Row, { kind: "said" }>; at: number }) {
  return (
    <div
      className="kd-tree-row"
      data-kind="said"
      data-at={at}
      aria-hidden="true"
      title={row.files.join("\n")}
      style={{ "--at": at, "--depth": row.depth } as CSSProperties}
    >
      <Spark size={12} />
      <span className="kd-tree-name">{row.text}</span>
    </div>
  );
}

/**
 * A review's files as a file explorer shows them (boards FT-session and FT-folders), the same in a session's review and
 * a pull request's: one flat list of rows of one height, each as far in as its depth says. The list follows the file
 * in view, and the arrow keys walk it without moving the diffs. Only the rows in sight are drawn, with the one Tab stops
 * at and the first file, which the filter's ↓ goes to.
 */
export function FileTree(props: Props) {
  const { rows, here, asked = null, ...each } = props;
  const branch = branchOf(rows, here);
  const list = useRef<HTMLDivElement>(null);
  const at = rowOf(rows, here);
  const part = useDrawn(list, rows);
  useKeptInSight(list, rows, at, here);
  const places = useMemo(() => placesOf(rows), [rows]);
  const named = useId();
  const { stop, keys } = useTreeFocus({ list, rows, at, here, folds: each.query === "", asked }, (step, row) => {
    if (row.kind === "file") (step === "mark" ? each.onToggleViewed : each.onPick)(row.file);
    else if (step === "turn" && isHolder(row)) each.onTurn(row);
    // The generated files aren't counted, so they have no mark of their own.
    else if (isHolder(row) && row.kind !== "generated") markAll(each, row);
  });
  const firstFile = rows.findIndex((row) => row.kind === "file");
  return (
    <>
      <ScrolledPath rows={rows} list={list} />
      {/* The mark is the list's own, at its row's place, so it can glide from one row to the next. */}
      <div
        ref={list}
        className="kd-tree"
        data-marked={at >= 0 || undefined}
        role="tree"
        aria-label="Files"
        style={{ "--here": at, "--rows": rows.length } as CSSProperties}
        {...keys}
      >
        {rows.map(
          (row, i) =>
            ((i >= part.from && i < part.to) || i === stop || i === firstFile) &&
            (row.kind === "said" ? (
              <SaidRow key={row.id} row={row} at={i} />
            ) : (
              <TreeRow
                key={row.id}
                {...each}
                row={row}
                at={i}
                id={`${named}-${i}`}
                place={places[i]?.place}
                of={places[i]?.of}
                marked={i === at}
                stop={i === stop}
                branch={branch && i >= branch.from && i <= branch.to ? branch.depth : undefined}
              />
            )),
        )}
      </div>
    </>
  );
}

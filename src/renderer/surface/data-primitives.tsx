// Data-driven table primitive and Shiki-highlighted code/diff primitive with line-range comments.

import {
  type DslNode,
  type DslValue,
  dslValueToJson,
  type EvalScope,
  type JsonValue,
  resolveVarPath,
  webAddress,
} from "@moonvane/dsl";
import { Copy, WrapText } from "lucide-react";
import { type CSSProperties, type MouseEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Code } from "../../ui/components/Diff.js";
import { copyText, ReportButton } from "../../ui/components/ReportButton.js";
import { grammarOfFence, languageOf, type Token, useColouredText } from "../review/highlight.js";
import { Badge } from "./Badge.js";
import { FolderTree, TreeMarks } from "./FolderTree.js";
import { readFolderTree, type TreeEntry } from "./folder-tree.js";
import { Icon } from "./Icon.js";
import { Prose } from "./Prose.js";
import { itemTargetOf, LinkTitle, type RenderCtx } from "./primitives.js";
import { Empty, Problem } from "./States.js";
import { SurfaceLink } from "./SurfaceLink.js";
import { areMoves, type ColumnKind, kindOfColumn, splitPath } from "./table-columns.js";

const MAX_TABLE_ROWS = 500;

export function resolveVal(v: DslValue | undefined, scope: EvalScope): JsonValue | undefined {
  if (!v) return undefined;
  if (v.kind === "var") return resolveVarPath(scope, v.root, v.path);
  return dslValueToJson(v);
}

export function strOf(v: DslValue | undefined, scope: EvalScope): string | undefined {
  const val = resolveVal(v, scope);
  if (val === undefined || val === null) return undefined;
  return typeof val === "string" ? val : String(val);
}

export function listStringsOf(v: DslValue | undefined, scope: EvalScope): string[] {
  const val = resolveVal(v, scope);
  if (Array.isArray(val)) return val.map((item) => String(item ?? ""));
  return [];
}

function cellText(row: JsonValue, col: string): string {
  if (row && typeof row === "object" && !Array.isArray(row)) {
    const val = (row as Record<string, JsonValue>)[col];
    if (val === undefined || val === null) return "";
    return typeof val === "object" ? JSON.stringify(val) : String(val);
  }
  return String(row ?? "");
}

function cellSortValue(row: JsonValue, col: string): number | string {
  if (row && typeof row === "object" && !Array.isArray(row)) {
    const val = (row as Record<string, JsonValue>)[col];
    if (typeof val === "number") return val;
    if (val === undefined || val === null) return "";
    return String(val).toLowerCase();
  }
  return String(row ?? "").toLowerCase();
}

/** The page a row's first cell with text opens: what the row holds under `key`, when that is a web address. */
function rowLink(row: JsonValue, key: string | undefined): string | null {
  return key === undefined || !row || typeof row !== "object" || Array.isArray(row) ? null : webAddress(row[key]);
}

const linkedCol = (row: JsonValue, cols: readonly string[]) => cols.find((col) => cellText(row, col) !== "");

function inferColumns(rows: readonly JsonValue[], explicit: readonly string[], linkKey: string | undefined): string[] {
  if (explicit.length > 0) return [...explicit];
  const first = rows[0];
  if (first && typeof first === "object" && !Array.isArray(first)) {
    const keys = Object.keys(first);
    return keys.length > 1 ? keys.filter((key) => key !== linkKey) : keys;
  }
  return ["value"];
}

function compareCells(a: number | string, b: number | string): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function parseSortSpec(raw: string | undefined): { col: string | null; dir: "asc" | "desc" } {
  if (!raw) return { col: null, dir: "asc" };
  if (raw.startsWith("-")) return { col: raw.slice(1) || null, dir: "desc" };
  return { col: raw, dir: "asc" };
}

function filterAndSortRows(
  rows: readonly JsonValue[],
  cols: readonly string[],
  query: string,
  sortCol: string | null,
  sortDir: "asc" | "desc",
): JsonValue[] {
  const q = query.trim().toLowerCase();
  const filtered = q
    ? rows.filter((row) => cols.some((col) => cellText(row, col).toLowerCase().includes(q)))
    : [...rows];
  if (!sortCol) return filtered;
  return filtered.sort((a, b) => {
    const cmp = compareCells(cellSortValue(a, sortCol), cellSortValue(b, sortCol));
    return sortDir === "asc" ? cmp : -cmp;
  });
}

/** The longest path, in letters, that keeps to one line. Two of them fit beside a reason at the width rows stack under. */
const LONGEST_KEPT_PATH = 32;

function Cell({ kind, text, href }: { kind: ColumnKind; text: string; href: string | null }) {
  if (kind === "path" && text !== "") {
    const { folder, name } = splitPath(text);
    const path = (
      <>
        <span className="kd-surf-table-folder">{folder}</span>
        <wbr />
        <span className="kd-surf-table-file">{name}</span>
      </>
    );
    return href ? (
      <SurfaceLink className="kd-surf-link" href={href}>
        {path}
      </SurfaceLink>
    ) : (
      path
    );
  }
  if (href) {
    return (
      <SurfaceLink className="kd-surf-link" href={href}>
        <LinkTitle title={text} />
      </SurfaceLink>
    );
  }
  if (kind === "status" && text !== "") return <Badge tone={undefined}>{text}</Badge>;
  return kind === "text" ? <Prose text={text} /> : text;
}

/** The letters across, with each column at its longest value, that fit the narrowest stage as columns. */
const LETTERS_THAT_FIT = 40;

/** Whether the columns fit at any width, so the rows never need to stack. */
const isSmall = (rows: readonly JsonValue[], cols: readonly string[]) =>
  cols.reduce((sum, col) => sum + Math.max(col.length, ...rows.map((row) => cellText(row, col).length)), 0) <=
  LETTERS_THAT_FIT;

/** What each column holds, and which two, if any, say where files move from and to. */
function describeColumns(rows: readonly JsonValue[], cols: readonly string[]) {
  const values = cols.map((col) => rows.map((row) => cellText(row, col)));
  // The first column names its row, so numbers there stand at the edge the eye starts from.
  const kinds = values.map((column, i) => {
    const kind = kindOfColumn(column);
    return i === 0 && kind === "number" ? "text" : kind;
  });
  const [from, to, ...others] = kinds.flatMap((kind, i) => (kind === "path" ? [i] : []));
  const moves =
    from !== undefined && to !== undefined && others.length === 0 && areMoves(values[from] ?? [], values[to] ?? []);
  return kinds.map((kind, i) => ({
    kind,
    wraps: kind === "path" && (values[i] ?? []).some((v) => v.length > LONGEST_KEPT_PATH),
    move: moves && i === from ? "from" : moves && i === to ? "to" : undefined,
  }));
}

/** What went wrong with a table's data, when it says so as `{ error: "..." }` in place of its rows. */
function errorOf(rows: JsonValue | undefined): string | null {
  const said = rows && typeof rows === "object" && !Array.isArray(rows) ? rows.error : null;
  return typeof said === "string" && said.trim() !== "" ? said : null;
}

/** Sortable, filterable data table bound to `$data.*` arrays. */
export function TableNode({
  node,
  ctx,
  scope,
  attrs,
}: {
  node: DslNode;
  ctx: RenderCtx;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
}) {
  const rawRows = resolveVal(node.props.from ?? node.args[0], scope);
  const allRows = Array.isArray(rawRows) ? rawRows : [];
  const limit = Math.max(1, Math.min(MAX_TABLE_ROWS, Number(resolveVal(node.props.limit, scope)) || MAX_TABLE_ROWS));
  const capped = allRows.slice(0, limit);
  const linkKey = strOf(node.props.link, scope);
  const cols = useMemo(
    () => inferColumns(capped, listStringsOf(node.props.cols, scope), linkKey),
    [capped, node.props.cols, scope, linkKey],
  );

  const columns = useMemo(() => describeColumns(capped, cols), [capped, cols]);
  const small = useMemo(() => isSmall(capped, cols), [capped, cols]);

  const sortBind = node.props.sort;
  const boundSort = sortBind?.kind === "var" ? strOf(sortBind, scope) : undefined;
  const [localSort, setLocalSort] = useState<{ col: string | null; dir: "asc" | "desc" }>({ col: null, dir: "asc" });
  const activeSort = sortBind?.kind === "var" ? parseSortSpec(boundSort) : localSort;

  const filterBind = node.props.filter;
  const query = filterBind ? (strOf(filterBind, scope) ?? "") : "";
  const empty = strOf(node.props.empty, scope) ?? "No rows to display";

  const visible = useMemo(
    () => filterAndSortRows(capped, cols, query, activeSort.col, activeSort.dir),
    [capped, cols, query, activeSort.col, activeSort.dir],
  );

  const toggleSort = (col: string) => {
    const nextDir: "asc" | "desc" = activeSort.col === col && activeSort.dir === "asc" ? "desc" : "asc";
    if (sortBind?.kind === "var" && sortBind.root === "ui") {
      ctx.state.setUiKey(sortBind.path, nextDir === "desc" ? `-${col}` : col);
    } else {
      setLocalSort({ col, dir: nextDir });
    }
  };

  const error = errorOf(rawRows);
  if (error !== null) {
    return (
      <Problem title="Couldn't read these rows." {...attrs}>
        {error}
      </Problem>
    );
  }
  if (allRows.length === 0) {
    return (
      <Empty icon="list" {...attrs}>
        {empty}
      </Empty>
    );
  }

  return (
    <div className="kd-surf-table-wrap" data-small={small || undefined} {...attrs}>
      <table className="kd-surf-table">
        <thead>
          <tr>
            {cols.map((col, i) => {
              const sorted = activeSort.col === col;
              const ariaSort = sorted ? (activeSort.dir === "asc" ? "ascending" : "descending") : "none";
              return (
                <th
                  key={col}
                  scope="col"
                  aria-sort={ariaSort}
                  data-kind={columns[i]?.kind}
                  data-wraps={columns[i]?.wraps || undefined}
                >
                  <button type="button" className="kd-surf-th-btn" onClick={() => toggleSort(col)}>
                    <span>{col}</span>
                    <Icon name={sorted && activeSort.dir === "desc" ? "arrow-down" : "arrow-up"} />
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {visible.length === 0 ? (
            <tr>
              <td colSpan={cols.length} className="kd-surf-table-none">
                <Empty icon="search">{empty}</Empty>
              </td>
            </tr>
          ) : (
            visible.map((row, idx) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: table rows may be anonymous JSON records
              <tr key={idx}>
                {cols.map((col, i) => {
                  const text = cellText(row, col);
                  const { kind = "text", wraps, move } = columns[i] ?? {};
                  const href = col === linkedCol(row, cols) ? rowLink(row, linkKey) : null;
                  return (
                    <td key={col} data-kind={kind} data-wraps={wraps || undefined} data-move={move} data-label={col}>
                      {move === "to" && <Icon name="arrow-right" />}
                      <Cell kind={kind} text={text} href={href} />
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
      {allRows.length > limit && (
        <div className="kd-surf-table-cap">
          Showing first {limit} of {allRows.length} rows
        </div>
      )}
    </div>
  );
}

type DiffKind = "add" | "del" | "hunk" | "ctx";

/** Whether a file's `--- ` and `+++ ` lines start here. */
const isFileHead = (lines: readonly string[], i: number): boolean =>
  Boolean(lines[i]?.startsWith("--- ") && lines[i + 1]?.startsWith("+++ "));

/** What each line of a diff is. In a hunk, `--- ` or `+++ ` alone is a changed line that starts with `--` or `++`; before one it is a file's. */
function diffKinds(lines: readonly string[]): DiffKind[] {
  let inHunk = false;
  return lines.map((line, i) => {
    if (line.startsWith("@@")) {
      inHunk = true;
      return "hunk";
    }
    if (line.startsWith("diff --git ") || isFileHead(lines, i)) inHunk = false;
    if (!inHunk && /^(---|\+\+\+) /.test(line)) return "ctx";
    return line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "ctx";
  });
}

function lineCommentMatch(
  comments: Readonly<Record<string, string>>,
  nodeId: string | undefined,
  lineNum: number,
): string | null {
  if (!nodeId) return null;
  const prefix = `${nodeId}:`;
  for (const key of Object.keys(comments)) {
    if (!key.startsWith(prefix)) continue;
    const range = key.slice(prefix.length);
    const dash = range.indexOf("-");
    if (dash < 0) {
      if (Number(range) === lineNum) return key;
    } else {
      const start = Number(range.slice(0, dash));
      const end = Number(range.slice(dash + 1));
      if (lineNum >= start && lineNum <= end) return key;
    }
  }
  return null;
}

function resolveGrammar(lang: string | undefined, file: string | undefined): string | null {
  if (lang) return grammarOfFence(lang);
  if (file) return languageOf(file);
  return null;
}

function TokenLine({ tokens }: { tokens: readonly Token[] }) {
  if (tokens.length === 0) return <>{"\n"}</>;
  return (
    <>
      {tokens.map((t, idx) =>
        t.role ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: token position within line is stable
          <Code key={idx} kind={t.role}>
            {t.text}
          </Code>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: token position within line is stable
          <span key={idx}>{t.text}</span>
        ),
      )}
    </>
  );
}

function diffPrefixOf(line: string, isDiff: boolean): string {
  if (!isDiff) return "";
  return line.startsWith("+") || line.startsWith("-") || line.startsWith(" ") ? (line[0] ?? "") : "";
}

/**
 * The number a line shows: its place in the block, or in a diff its place in the new file, which its hunk's head gives.
 * A line that isn't in the new file has none (one it removes, or git's own `\ No newline`), and a diff without hunk heads has none at all.
 */
function shownNumbers(lines: readonly string[], isDiff: boolean): (number | null)[] {
  if (!isDiff) return lines.map((_, i) => i + 1);
  let next: number | null = null;
  return lines.map((line, i) => {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
    // The next file's head ends the hunk. Its own count can't say so: a diff written by hand often has it wrong.
    const head = line.startsWith("diff --git ") || isFileHead(lines, i);
    if (hunk) next = Number(hunk[1]);
    else if (head) next = null;
    return next === null || hunk || /^[-\\]/.test(line) ? null : next++;
  });
}

/** A line's number while it can be commented on, or a dot once it has been. */
function LineButton(props: {
  name: string;
  note: string | undefined;
  onClick: (e: MouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="kd-surf-line-num kd-surf-line-btn"
      aria-label={props.name}
      title={props.note ?? `${props.name} (Shift+click for range)`}
      onClick={props.onClick}
    >
      {props.note ? "●" : props.children}
    </button>
  );
}

function CodeLineRow({
  lineNum,
  shownNum,
  kind,
  prefix,
  showLines,
  canCommentLines,
  commentNote,
  tokens,
  onLineClick,
}: {
  /** Its place in the block, which a comment on it names. */
  lineNum: number;
  shownNum: number | null;
  kind: DiffKind | undefined;
  prefix: string;
  showLines: boolean;
  canCommentLines: boolean;
  commentNote: string | undefined;
  tokens: readonly Token[];
  onLineClick: (lineNum: number, e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const interactiveNum = canCommentLines || Boolean(commentNote);
  const name = shownNum === null ? `Comment on diff line ${lineNum}` : `Comment on line ${shownNum}`;

  return (
    <span className="kd-surf-code-line" data-diff-line={kind} data-commented={commentNote ? "true" : undefined}>
      {showLines &&
        (interactiveNum ? (
          <LineButton name={name} note={commentNote} onClick={(e) => onLineClick(lineNum, e)}>
            {shownNum ?? "·"}
          </LineButton>
        ) : (
          <span className="kd-surf-line-num" aria-hidden="true">
            {shownNum}
          </span>
        ))}
      {prefix && <span className="kd-surf-diff-sign">{prefix}</span>}
      <span className="kd-surf-code-text">
        <TokenLine tokens={tokens} />
      </span>
    </span>
  );
}

/** A text body: the positional string, or else `value=`. */
export function bodyOf(node: DslNode, scope: EvalScope): string {
  const positional = strOf(node.args[0], scope);
  if (positional !== undefined) return positional;
  const bound = resolveVal(node.props.value, scope);
  if (bound === undefined || bound === null) return "";
  // A list or object bound by mistake shows as its JSON, so the user sees the data rather than `[object Object]`.
  return typeof bound === "string" ? bound : JSON.stringify(bound, null, 2);
}

/** In Comment mode, a click on a line's number comments on it, and Shift and a click on the lines from the last one to it. */
function useLineComments(node: DslNode, ctx: RenderCtx) {
  const [anchorLine, setAnchorLine] = useState<number | null>(null);
  const target = itemTargetOf(node.id, ctx);
  const onLineClick = (lineNum: number, e: MouseEvent<HTMLButtonElement>) => {
    if (!target || ctx.readOnly) return;
    e.stopPropagation();
    if (e.shiftKey && anchorLine !== null && anchorLine !== lineNum) {
      const start = Math.min(anchorLine, lineNum);
      const end = Math.max(anchorLine, lineNum);
      ctx.state.setActiveCommentTarget(`${target}:${start}-${end}`);
      return;
    }
    setAnchorLine(lineNum);
    ctx.state.setActiveCommentTarget(`${target}:${lineNum}`);
  };
  return {
    target,
    canCommentLines: !ctx.readOnly && Boolean(target) && ctx.state.draft.mode === "comment",
    onLineClick,
  };
}

/** Whether lines are wider than the block (`wide`), and whether any goes on past its right edge as it is scrolled now (`runsOn`). */
function useRunsOn(changes: unknown) {
  const pre = useRef<HTMLPreElement>(null);
  const [wide, setWide] = useState(false);
  const [runsOn, setRunsOn] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new text or colours change the width without a resize.
  useEffect(() => {
    const el = pre.current;
    if (!el) return;
    const look = () => {
      const past = el.scrollWidth - el.clientWidth;
      setWide(past > 1);
      setRunsOn(past - el.scrollLeft > 1);
    };
    look();
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(look);
    resized?.observe(el);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      resized?.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, [changes]);
  return { pre, wide, runsOn };
}

/** What a block is, when it says so: its file, or its language and, for a diff, how many lines come and go. */
function CodeTitle({
  file,
  lang,
  diff,
}: {
  file: string | undefined;
  lang: string | null;
  diff: readonly string[] | null;
}) {
  const kinds = diff && diffKinds(diff);
  const count = (kind: DiffKind) => kinds?.filter((k) => k === kind).length;
  const { folder, name } = splitPath(file ?? "");
  return (
    <>
      {file && <Icon name={diff ? "git-commit-horizontal" : "file-code"} />}
      <span className="kd-surf-code-name" title={file}>
        <span className="kd-surf-code-folder">{folder}</span>
        <wbr />
        {file ? name : (lang ?? (diff ? null : "Text"))}
      </span>
      {diff && (
        <span className="kd-surf-code-counts">
          <span data-diff-line="add">+{count("add")}</span> <span data-diff-line="del">−{count("del")}</span>
        </span>
      )}
    </>
  );
}

function CodeLines({
  node,
  ctx,
  rawLines,
  coloured,
  showLines,
}: {
  node: DslNode;
  ctx: RenderCtx;
  rawLines: readonly string[];
  coloured: ReturnType<typeof useColouredText>["lines"];
  showLines: boolean;
}) {
  const isDiff = node.kind === "diff";
  const shown = useMemo(() => shownNumbers(rawLines, isDiff), [rawLines, isDiff]);
  const kinds = useMemo(() => (isDiff ? diffKinds(rawLines) : null), [rawLines, isDiff]);
  const { target, canCommentLines, onLineClick } = useLineComments(node, ctx);
  const { comments } = ctx.state.draft;
  const notes = rawLines.map((_, i) => comments[lineCommentMatch(comments, target, i + 1) ?? ""]);
  const hasColumn = canCommentLines || shown.some((n) => n !== null) || notes.some(Boolean);
  const digits = String(shown.reduce<number>((most, n) => Math.max(most, n ?? 0), 0)).length;
  return (
    // Every row's column fits the longest number in the block, so the code of a line without one is still in line.
    <code style={digits > 3 ? ({ "--gutter-number": `${digits}ch` } as CSSProperties) : undefined}>
      {rawLines.map((raw, i) => {
        const prefix = diffPrefixOf(raw, isDiff);
        return (
          <CodeLineRow
            // biome-ignore lint/suspicious/noArrayIndexKey: 1-based line position is line identity
            key={i}
            lineNum={i + 1}
            shownNum={shown[i] ?? null}
            kind={kinds?.[i]}
            prefix={prefix}
            showLines={showLines && hasColumn}
            canCommentLines={canCommentLines}
            commentNote={notes[i]}
            tokens={coloured[i] ?? [{ text: prefix ? raw.slice(1) : raw }]}
            onLineClick={onLineClick}
          />
        );
      })}
    </code>
  );
}

/** What a reader can do with the code: wrap its lines, when some don't fit (`wrap`), and copy it. */
function CodeTools({ body, wrap }: { body: string; wrap: { on: boolean; toggle: () => void } | null }) {
  return (
    <span className="kd-surf-code-tools">
      {wrap && (
        <Button variant="quiet" aria-pressed={wrap.on} onClick={wrap.toggle}>
          <WrapText className="kd-surf-icon" aria-hidden="true" />
          Wrap
        </Button>
      )}
      <ReportButton
        label="Copy"
        icon={<Copy className="kd-surf-icon" aria-hidden="true" />}
        variant="quiet"
        run={() => copyText(body, "Copied.", "the code")}
      />
    </span>
  );
}

/** A block's code, line by line and in its colours. `lang` is the language it names, unless that is plain text. */
function useCode(node: DslNode, scope: EvalScope) {
  const file = strOf(node.props.file, scope);
  const said = strOf(node.props.lang, scope);
  const showLines = node.props.lines ? Boolean(resolveVal(node.props.lines, scope)) : true;
  // The closing quotes of a body stand on a line of their own, which isn't a line of the code.
  const body = bodyOf(node, scope).replace(/\n$/, "");
  const isDiff = node.kind === "diff";

  const rawLines = useMemo(() => body.split("\n"), [body]);
  const highlightInput = useMemo(
    () => (isDiff ? rawLines.map((line) => (diffPrefixOf(line, true) ? line.slice(1) : line)).join("\n") : body),
    [isDiff, rawLines, body],
  );
  const grammar = resolveGrammar(said, file);
  const { lines: coloured } = useColouredText(highlightInput, grammar);
  return {
    body,
    file,
    lang: said && !/^(text|txt|plain|plaintext)$/i.test(said) ? said : null,
    grammar,
    isDiff,
    showLines,
    rawLines,
    coloured,
  };
}

/** A block's head: what it is, then `tools`. In a mockup a plain block has neither, so only its `children`. */
function CodeHead(props: { code: ReturnType<typeof useCode>; tools: ReactNode; children: ReactNode }) {
  const { file, lang, isDiff, rawLines } = props.code;
  if (!file && !lang && !isDiff && !props.tools) return props.children;
  return (
    <div className="kd-surf-code-head">
      <CodeTitle file={file} lang={lang} diff={isDiff ? rawLines : null} />
      {props.tools}
      {props.children}
    </div>
  );
}

type CodeProps = {
  node: DslNode;
  ctx: RenderCtx;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
  headerPin: React.ReactNode;
};

const TEXT_LANGS: readonly (string | undefined)[] = [undefined, "text", "txt", "plain", "plaintext"];

/** The folder listing a `code` block holds, when it is plain or says it is one; null for any other block. */
function useFolderTree(node: DslNode, scope: EvalScope, streaming?: boolean) {
  const lang = strOf(node.props.lang, scope);
  const said = lang === "tree";
  const mayBe = node.kind === "code" && !strOf(node.props.file, scope) && (said || TEXT_LANGS.includes(lang));
  const body = mayBe ? bodyOf(node, scope).replace(/\n$/, "") : null;
  const entries = useMemo(() => {
    if (body === null) return null;
    // Half of a line may not read as one yet, and the tree must not turn into code until it does.
    return (
      readFolderTree(body, said) ??
      (streaming ? readFolderTree(body.slice(0, Math.max(0, body.lastIndexOf("\n"))), said) : null)
    );
  }, [body, said, streaming]);
  return body !== null && entries ? { body, entries } : null;
}

/** A folder listing. Its lines have numbers only to comment on them, so `lines=false` changes nothing here. */
function FolderTreeBlock({
  tree,
  node,
  ctx,
  attrs,
  headerPin,
}: CodeProps & { tree: { body: string; entries: TreeEntry[] } }) {
  const { target, canCommentLines, onLineClick } = useLineComments(node, ctx);
  const { comments } = ctx.state.draft;
  const noteOn = (line: number) => comments[lineCommentMatch(comments, target, line) ?? ""];
  return (
    <div className="kd-surf-code kd-surf-tree-block" data-kind={node.kind} {...attrs}>
      {!ctx.mockup && <CodeTools body={tree.body} wrap={null} />}
      {headerPin}
      <TreeMarks entries={tree.entries} />
      <FolderTree
        entries={tree.entries}
        isCommented={(line) => Boolean(noteOn(line))}
        lineButton={(line) =>
          (canCommentLines || noteOn(line)) && (
            <LineButton name={`Comment on line ${line}`} note={noteOn(line)} onClick={(e) => onLineClick(line, e)}>
              {line}
            </LineButton>
          )
        }
      />
    </div>
  );
}

/** A `code` or `diff` block: a plain one that holds a folder listing is drawn as a tree, any other as code. */
export function CodeNode(props: CodeProps) {
  const tree = useFolderTree(props.node, props.scope, props.ctx.streaming);
  return tree ? <FolderTreeBlock {...props} tree={tree} /> : <ShikiCodeNode {...props} />;
}

/**
 * Shiki Web Worker syntax-highlighted `code` and `diff` primitive with optional line numbers and line-range comments.
 * The body is the positional string, or else `value=` (often `$data.*`), so Claude can bind code it already holds.
 */
function ShikiCodeNode({ node, ctx, scope, attrs, headerPin }: CodeProps) {
  const code = useCode(node, scope);
  const { body, file, grammar, isDiff, showLines, rawLines, coloured } = code;
  const [wrap, setWrap] = useState(false);
  const { pre, wide, runsOn } = useRunsOn(coloured);
  const one = rawLines.length === 1 && !file && !isDiff;
  // A line on its own always wraps.
  const canWrap = !one && (wide || wrap);
  // A mockup's code is part of the picture.
  const tools = ctx.mockup ? null : (
    <CodeTools body={body} wrap={canWrap ? { on: wrap, toggle: () => setWrap(!wrap) } : null} />
  );

  return (
    <div className="kd-surf-code" data-kind={node.kind} data-one={one || undefined} {...attrs}>
      {!one && (
        <CodeHead code={code} tools={tools}>
          {headerPin}
        </CodeHead>
      )}
      <pre
        ref={pre}
        className="kd-surf-pre"
        data-wrap={wrap || one || undefined}
        data-runs-on={runsOn || undefined}
        data-shell={(one && grammar === "bash" && !body.startsWith("$")) || undefined}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys.
        tabIndex={0}
      >
        <CodeLines node={node} ctx={ctx} rawLines={rawLines} coloured={coloured} showLines={showLines && !one} />
      </pre>
      {one && tools}
      {one && headerPin}
    </div>
  );
}

/** A sparkline's own units: its drawing's width and height, and the room its line's ends need. */
const SPARK_W = 160;
const SPARK_H = 36;
const SPARK_PAD = 3;

/** `high` is each value's height over the lowest, 0 to 1. */
function SparkBars({ high }: { high: readonly number[] }) {
  const step = (SPARK_W - SPARK_PAD * 2) / high.length;
  return high.map((share, i) => {
    const height = Math.max(2, share * (SPARK_H - SPARK_PAD * 2));
    return (
      <rect
        // biome-ignore lint/suspicious/noArrayIndexKey: index is data point position
        key={i}
        className="kd-surf-sparkline-bar"
        data-latest={i === high.length - 1 || undefined}
        x={SPARK_PAD + i * step + 1}
        y={SPARK_H - SPARK_PAD - height}
        width={Math.max(2, step - 2)}
        height={height}
        rx={1}
      />
    );
  });
}

function SparkLine({ high }: { high: readonly number[] }) {
  const xOf = (i: number) =>
    high.length === 1 ? SPARK_W / 2 : SPARK_PAD + (i / (high.length - 1)) * (SPARK_W - SPARK_PAD * 2);
  const yOf = (share: number) => SPARK_H - SPARK_PAD - share * (SPARK_H - SPARK_PAD * 2);
  const points = high.map((share, i) => `${xOf(i).toFixed(1)},${yOf(share).toFixed(1)}`).join(" ");
  const last = high.length - 1;
  return (
    <>
      {/* One value has no line to stand under. */}
      {last > 0 && (
        <polygon className="kd-surf-sparkline-area" points={`${xOf(0)},${SPARK_H} ${points} ${xOf(last)},${SPARK_H}`} />
      )}
      <polyline className="kd-surf-sparkline-path" fill="none" points={points} />
      <circle className="kd-surf-sparkline-latest" cx={xOf(last)} cy={yOf(high[last] ?? 0)} r={SPARK_PAD} />
    </>
  );
}

/** Pure inline SVG sparkline / bar-chart primitive bound to numeric `$data.*` arrays. */
export function SparklineNode({
  node,
  scope,
  attrs,
}: {
  node: DslNode;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
}) {
  const raw = resolveVal(node.props.values ?? node.args[0], scope);
  const nums = Array.isArray(raw) ? raw.filter((v): v is number => typeof v === "number" && Number.isFinite(v)) : [];
  const label = strOf(node.props.label, scope) ?? strOf(node.args[1], scope);
  const kind = strOf(node.props.kind, scope) === "bar" ? "bar" : "line";

  if (nums.length === 0) {
    return (
      <Empty icon="chart-column" {...attrs}>
        {label ? `${label}: no data` : "No chart data"}
      </Empty>
    );
  }

  const explicitMin = Number(resolveVal(node.props.min, scope));
  const explicitMax = Number(resolveVal(node.props.max, scope));
  const minVal = Number.isFinite(explicitMin) && node.props.min ? explicitMin : Math.min(...nums);
  const maxVal = Number.isFinite(explicitMax) && node.props.max ? explicitMax : Math.max(...nums);
  const span = maxVal - minVal || 1;
  const high = nums.map((v) => (v - minVal) / span);

  return (
    <div className="kd-surf-sparkline" {...attrs}>
      {label && (
        <div className="kd-surf-sparkline-head">
          <span>{label}</span>
          <span className="kd-surf-sparkline-range">
            <strong>{nums.at(-1)}</strong> {minVal} to {maxVal}
          </span>
        </div>
      )}
      <svg
        className="kd-surf-sparkline-svg"
        viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
        width={SPARK_W}
        height={SPARK_H}
        role="img"
        aria-label={label ? `${label}: ${nums.join(", ")}` : `Sparkline: ${nums.join(", ")}`}
      >
        {kind === "bar" ? <SparkBars high={high} /> : <SparkLine high={high} />}
      </svg>
    </div>
  );
}

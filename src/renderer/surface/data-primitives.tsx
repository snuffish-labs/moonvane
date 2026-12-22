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
import { type MouseEvent, useMemo, useState } from "react";
import { Code } from "../../ui/components/Diff.js";
import { grammarOfFence, languageOf, type Token, useColouredText } from "../review/highlight.js";
import { Badge } from "./Badge.js";
import { Icon } from "./Icon.js";
import { Prose } from "./Prose.js";
import { itemTargetOf, LinkTitle, type RenderCtx } from "./primitives.js";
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
  const kinds = values.map(kindOfColumn);
  const [from, to, ...others] = kinds.flatMap((kind, i) => (kind === "path" ? [i] : []));
  const moves =
    from !== undefined && to !== undefined && others.length === 0 && areMoves(values[from] ?? [], values[to] ?? []);
  return kinds.map((kind, i) => ({
    kind,
    wraps: kind === "path" && (values[i] ?? []).some((v) => v.length > LONGEST_KEPT_PATH),
    move: moves && i === from ? "from" : moves && i === to ? "to" : undefined,
  }));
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

  if (allRows.length === 0) {
    return (
      <div className="kd-surf-table-empty kd-surf-muted" {...attrs}>
        {empty}
      </div>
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
              <td colSpan={cols.length} className="kd-surf-table-none kd-surf-muted">
                {empty}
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

function diffKindOf(line: string): DiffKind {
  if (line.startsWith("@@")) return "hunk";
  if (line.startsWith("+") && !line.startsWith("+++")) return "add";
  if (line.startsWith("-") && !line.startsWith("---")) return "del";
  return "ctx";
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

function CodeLineRow({
  raw,
  lineNum,
  isDiff,
  showLines,
  canCommentLines,
  commentNote,
  tokens,
  onLineClick,
}: {
  raw: string;
  lineNum: number;
  isDiff: boolean;
  showLines: boolean;
  canCommentLines: boolean;
  commentNote: string | undefined;
  tokens: readonly Token[];
  onLineClick: (lineNum: number, e: MouseEvent<HTMLButtonElement>) => void;
}) {
  const kind = isDiff ? diffKindOf(raw) : undefined;
  const prefix = diffPrefixOf(raw, isDiff);
  const interactiveNum = canCommentLines || Boolean(commentNote);

  return (
    <span className="kd-surf-code-line" data-diff-line={kind} data-commented={commentNote ? "true" : undefined}>
      {showLines &&
        (interactiveNum ? (
          <button
            type="button"
            className="kd-surf-line-num kd-surf-line-btn"
            aria-label={`Comment on line ${lineNum}`}
            title={commentNote ?? `Comment on line ${lineNum} (Shift+click for range)`}
            onClick={(e) => onLineClick(lineNum, e)}
          >
            {commentNote ? "●" : lineNum}
          </button>
        ) : (
          <span className="kd-surf-line-num" aria-hidden="true">
            {lineNum}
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

/**
 * Shiki Web Worker syntax-highlighted `code` and `diff` primitive with optional line numbers and line-range comments.
 * The body is the positional string, or else `value=` (often `$data.*`), so Claude can bind code it already holds.
 */
export function ShikiCodeNode({
  node,
  ctx,
  scope,
  attrs,
  headerPin,
}: {
  node: DslNode;
  ctx: RenderCtx;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
  headerPin: React.ReactNode;
}) {
  const file = strOf(node.props.file, scope);
  const lang = strOf(node.props.lang, scope);
  const showLines = node.props.lines ? Boolean(resolveVal(node.props.lines, scope)) : true;
  const body = bodyOf(node, scope);
  const isDiff = node.kind === "diff";
  const [anchorLine, setAnchorLine] = useState<number | null>(null);

  const rawLines = useMemo(() => body.split("\n"), [body]);
  const highlightInput = useMemo(
    () => (isDiff ? rawLines.map((line) => (diffPrefixOf(line, true) ? line.slice(1) : line)).join("\n") : body),
    [isDiff, rawLines, body],
  );
  const grammar = resolveGrammar(lang, file);
  const { lines: coloured } = useColouredText(highlightInput, grammar);
  const target = itemTargetOf(node.id, ctx);
  const canCommentLines = !ctx.readOnly && Boolean(target) && ctx.state.draft.mode === "comment";

  const handleLineClick = (lineNum: number, e: MouseEvent<HTMLButtonElement>) => {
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

  return (
    <div className="kd-surf-code" data-kind={node.kind} {...attrs}>
      {(file || lang || headerPin) && (
        <div className="kd-surf-code-head">
          <span>{file ?? lang ?? node.kind}</span>
          {headerPin}
        </div>
      )}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take focus to scroll by keys. */}
      <pre className="kd-surf-pre" tabIndex={0}>
        <code>
          {rawLines.map((raw, i) => {
            const lineNum = i + 1;
            const commentKey = lineCommentMatch(ctx.state.draft.comments, target, lineNum);
            const fallbackText = diffPrefixOf(raw, isDiff) ? raw.slice(1) : raw;
            return (
              <CodeLineRow
                // biome-ignore lint/suspicious/noArrayIndexKey: 1-based line position is line identity
                key={i}
                raw={raw}
                lineNum={lineNum}
                isDiff={isDiff}
                showLines={showLines}
                canCommentLines={canCommentLines}
                commentNote={commentKey ? ctx.state.draft.comments[commentKey] : undefined}
                tokens={coloured[i] ?? [{ text: fallbackText }]}
                onLineClick={handleLineClick}
              />
            );
          })}
        </code>
      </pre>
    </div>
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
      <div className="kd-surf-sparkline kd-surf-muted" {...attrs}>
        {label ? `${label}: no data` : "No chart data"}
      </div>
    );
  }

  const explicitMin = Number(resolveVal(node.props.min, scope));
  const explicitMax = Number(resolveVal(node.props.max, scope));
  const minVal = Number.isFinite(explicitMin) && node.props.min ? explicitMin : Math.min(...nums);
  const maxVal = Number.isFinite(explicitMax) && node.props.max ? explicitMax : Math.max(...nums);
  const span = maxVal - minVal || 1;
  const w = 160;
  const h = 36;
  const pad = 3;
  const latest = nums[nums.length - 1];

  const points = nums
    .map((v, i) => {
      const x = nums.length === 1 ? w / 2 : pad + (i / (nums.length - 1)) * (w - pad * 2);
      const y = h - pad - ((v - minVal) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const barWidth = Math.max(2, (w - pad * 2) / nums.length - 2);

  return (
    <div className="kd-surf-sparkline" {...attrs}>
      {label && (
        <div className="kd-surf-sparkline-head">
          <span>{label}</span>
          <span className="kd-surf-mono">
            {latest} ({minVal}–{maxVal})
          </span>
        </div>
      )}
      <svg
        className="kd-surf-sparkline-svg"
        viewBox={`0 0 ${w} ${h}`}
        width={w}
        height={h}
        role="img"
        aria-label={label ? `${label}: ${nums.join(", ")}` : `Sparkline: ${nums.join(", ")}`}
      >
        {kind === "bar" ? (
          nums.map((v, i) => {
            const x = pad + i * ((w - pad * 2) / nums.length) + 1;
            const barH = Math.max(2, ((v - minVal) / span) * (h - pad * 2));
            return (
              <rect
                // biome-ignore lint/suspicious/noArrayIndexKey: index is data point position
                key={i}
                className="kd-surf-sparkline-bar"
                x={x}
                y={h - pad - barH}
                width={barWidth}
                height={barH}
                rx={1}
              />
            );
          })
        ) : (
          <polyline className="kd-surf-sparkline-path" fill="none" points={points} />
        )}
      </svg>
    </div>
  );
}

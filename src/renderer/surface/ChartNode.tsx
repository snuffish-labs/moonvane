// The `chart` primitive: bars, lines or areas over `$data.*` rows, on one axis, with its numbers in a table below.

import type { DslNode, EvalScope, JsonValue } from "@moonvane/dsl";
import { useState } from "react";
import { listStringsOf, resolveVal, strOf } from "./data-primitives.js";
import { Empty } from "./States.js";

const MAX_POINTS = 500;
/** The series colours that stay apart for colour-blind readers when lines cross (DESIGN.md, *Chart series*). */
const MAX_SERIES = 3;
const MAX_X_LABELS = 6;

type Point = { id: number; x: string; values: (number | null)[] };

/** More bars than this get no space between them, or the space would leave no width for the bars. */
const MAX_SPACED_BARS = 60;

// 15 digits is all a double holds for certain, so 0.0001 shows whole and 0.1 + 0.2 shows as 0.3.
const exact = new Intl.NumberFormat("en", { maximumSignificantDigits: 15 });
const compact = new Intl.NumberFormat("en", { notation: "compact" });
const valueText = (n: number | null): string => (n === null ? "—" : exact.format(n));

/** The ticks' labels, compact (20K) from 10,000 up unless that would give two ticks the same label. */
export function tickLabels(ticks: readonly number[]): string[] {
  const short = ticks.map((n) => compact.format(n));
  const large = ticks.some((n) => Math.abs(n) >= 10_000);
  return large && new Set(short).size === ticks.length ? short : ticks.map((n) => exact.format(n));
}

/** Clean, evenly spaced ticks that cover every value, three to six of them; from zero when marks grow from a baseline. */
export function axisTicks(values: readonly number[], fromZero: boolean): number[] {
  const lo = Math.min(...values, ...(fromZero ? [0] : []));
  const hi = Math.max(...values, ...(fromZero ? [0] : []));
  const span = hi - lo || Math.abs(hi) || 1;
  const power = 10 ** Math.floor(Math.log10(span / 4));
  // The slack keeps a rounding error, such as 0.0004 / 4 a hair over 0.0001, from doubling the step or adding a tick.
  const slack = 1e-6;
  const step = ([1, 2, 5].find((m) => m >= span / 4 / power - slack) ?? 10) * power;
  const first = Math.floor(lo / step + slack);
  const last = Math.max(Math.ceil(hi / step - slack), first + 1);
  // Rounded to the step's own decimals, or 3 × 0.1 would be 0.30000000000000004.
  const decimals = Math.min(100, Math.max(0, -Math.floor(Math.log10(step))));
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toFixed(decimals)));
}

function pointsOf(rows: JsonValue | undefined, x: string | undefined, series: readonly string[]): Point[] {
  if (!Array.isArray(rows)) return [];
  return rows.slice(0, MAX_POINTS).map((row, i) => {
    const cells = row !== null && typeof row === "object" && !Array.isArray(row) ? row : {};
    const values = series.map((key) => {
      const value = cells[key];
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    });
    return { id: i, x: String((x === undefined ? undefined : cells[x]) ?? i + 1), values };
  });
}

const numbersOf = (points: readonly Point[]): number[] =>
  points.flatMap((p) => p.values).filter((v): v is number => v !== null);

/** The unbroken runs of a series' values as SVG points, so a missing value leaves a gap rather than a made-up line. */
function runsOf(points: readonly Point[], series: number, y: (n: number) => number): { x: number; y: number }[][] {
  const runs: { x: number; y: number }[][] = [[]];
  points.forEach((point, i) => {
    const value = point.values[series] ?? null;
    if (value === null) runs.push([]);
    else runs.at(-1)?.push({ x: ((i + 0.5) / points.length) * 100, y: y(value) });
  });
  return runs.filter((run) => run.length > 0);
}

function Lines({
  points,
  count,
  area,
  y,
}: {
  points: readonly Point[];
  count: number;
  area: boolean;
  y: (n: number) => number;
}) {
  return (
    <svg className="kd-surf-chart-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: count }, (_, s) => s).flatMap((s) =>
        runsOf(points, s, y).map((run) => {
          // A lone value has no line to draw, so a zero-length one shows it as a round dot.
          const path = (run.length === 1 ? [...run, ...run] : run).map((p) => `${p.x} ${p.y}`).join("L");
          const [first, last] = [run[0]?.x, run.at(-1)?.x];
          return (
            <g key={`${s}-${first}`} data-series={s + 1}>
              {area && <path className="kd-surf-chart-area" d={`M${path}L${last} ${y(0)}L${first} ${y(0)}Z`} />}
              <path className="kd-surf-chart-line" data-lone={run.length === 1 || undefined} d={`M${path}`} />
            </g>
          );
        }),
      )}
    </svg>
  );
}

function Bars({ point, series, y }: { point: Point; series: readonly string[]; y: (n: number) => number }) {
  return (
    <>
      {series.map((name, s) => {
        const value = point.values[s] ?? 0;
        return (
          <span key={name} className="kd-surf-chart-slot">
            <span
              className="kd-surf-chart-bar"
              data-series={s + 1}
              data-negative={value < 0 || undefined}
              style={{ top: `${Math.min(y(value), y(0))}%`, height: `${Math.abs(y(value) - y(0))}%` }}
            />
          </span>
        );
      })}
    </>
  );
}

function Plot({
  points,
  series,
  kind,
  hovered,
  onHover,
}: {
  points: readonly Point[];
  series: readonly string[];
  kind: string;
  hovered: number | null;
  onHover: (index: number | null) => void;
}) {
  const ticks = axisTicks(numbersOf(points), kind !== "line");
  const labels = tickLabels(ticks);
  const [lo, hi] = [ticks[0] ?? 0, ticks.at(-1) ?? 1];
  const at = (n: number): number => 100 - ((n - lo) / (hi - lo)) * 100;
  const every = Math.ceil(points.length / MAX_X_LABELS);

  return (
    <div className="kd-surf-chart-plot" aria-hidden="true">
      <div className="kd-surf-chart-ticks">
        {/* The widest label holds the column open; the ticks themselves are placed over it. */}
        <span className="kd-surf-chart-sizer">{labels.reduce((a, b) => (b.length > a.length ? b : a))}</span>
        {ticks.map((tick, i) => (
          <span key={tick} className="kd-surf-chart-tick" style={{ top: `${at(tick)}%` }}>
            {labels[i]}
          </span>
        ))}
      </div>
      <div
        className="kd-surf-chart-bands"
        data-dense={points.length * series.length > MAX_SPACED_BARS || undefined}
        onPointerLeave={() => onHover(null)}
      >
        {ticks.map((tick) => (
          <span key={tick} className="kd-surf-chart-grid" style={{ top: `${at(tick)}%` }} />
        ))}
        {points.map((point, i) => (
          <div
            key={point.id}
            className="kd-surf-chart-band"
            data-hovered={hovered === i || undefined}
            onPointerEnter={() => onHover(i)}
          >
            {kind === "bar" && <Bars point={point} series={series} y={at} />}
          </div>
        ))}
        {kind !== "bar" && <Lines points={points} count={series.length} area={kind === "area"} y={at} />}
      </div>
      <div className="kd-surf-chart-xs">
        {points.map((point, i) =>
          i % every === 0 ? (
            <span
              key={point.id}
              style={{ left: `${((i + 0.5) / points.length) * 100}%`, maxWidth: `${(every / points.length) * 100}%` }}
            >
              {point.x}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function ChartTable({ x, series, points }: { x: string; series: readonly string[]; points: readonly Point[] }) {
  return (
    <details className="kd-surf-chart-data">
      <summary>Show data</summary>
      {/* A few columns of numbers, which fit at any width. */}
      <div className="kd-surf-table-wrap" data-small="true">
        <table className="kd-surf-table">
          <thead>
            <tr>
              <th>{x}</th>
              {series.map((name) => (
                <th key={name} data-kind="number">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.id}>
                <td data-kind="text">{point.x}</td>
                {series.map((name, s) => (
                  <td key={name} data-kind="number">
                    {valueText(point.values[s] ?? null)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** Bar, line or area chart over an array of objects in `$data.*`. The head reads out the pointed-at row, else the last. */
export function ChartNode({
  node,
  scope,
  attrs,
}: {
  node: DslNode;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const label = strOf(node.props.label, scope);
  const kind = strOf(node.props.kind, scope) ?? "bar";
  const y = strOf(node.props.y, scope);
  const asked = [...new Set([...(y === undefined ? [] : [y]), ...listStringsOf(node.props.series, scope)])];
  const series = asked.slice(0, MAX_SERIES);
  const x = strOf(node.props.x, scope);
  const rows = resolveVal(node.props.from, scope);
  const points = pointsOf(rows, x, series);
  const total = Array.isArray(rows) ? rows.length : 0;
  const shown = points[hovered ?? points.length - 1] ?? points.at(-1);

  if (numbersOf(points).length === 0 || !shown) {
    return (
      <Empty icon="chart-column" {...attrs}>
        {label ? `${label}: no data` : "No chart data"}
      </Empty>
    );
  }

  const cut = [
    asked.length > MAX_SERIES ? `the first ${MAX_SERIES} of ${asked.length} series` : null,
    total > MAX_POINTS ? `the first ${MAX_POINTS} of ${total} rows` : null,
  ].filter((part) => part !== null);

  return (
    <figure className="kd-surf-chart" aria-label={label ?? "Chart"} {...attrs}>
      <figcaption className="kd-surf-chart-head">
        <span className="kd-surf-chart-label">{label}</span>
        <span className="kd-surf-chart-readout">
          <span>{shown.x}</span>
          {series.map((name, s) => (
            <span key={name} className="kd-surf-chart-key">
              <span className="kd-surf-chart-swatch" data-series={s + 1} />
              {name} <strong>{valueText(shown.values[s] ?? null)}</strong>
            </span>
          ))}
        </span>
      </figcaption>
      <Plot points={points} series={series} kind={kind} hovered={hovered} onHover={setHovered} />
      {cut.length > 0 && <div className="kd-surf-muted">Shows {cut.join(" and ")}.</div>}
      <ChartTable x={x ?? "#"} series={series} points={points} />
    </figure>
  );
}

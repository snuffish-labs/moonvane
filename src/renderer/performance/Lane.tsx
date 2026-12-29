import type { Lane as Steps } from "../../shared/performance.js";

const HEIGHT = 22;

/** Each stretch of steps that has a value, as its points. */
function stretches(values: readonly (number | null)[], most: number): string[][] {
  const all: string[][] = [[]];
  for (const [i, value] of values.entries()) {
    if (value === null) all.push([]);
    else all.at(-1)?.push(`${i} ${(HEIGHT * (1 - Math.min(value / most, 1))).toFixed(2)}`);
  }
  return all.filter((points) => points.length > 0);
}

/**
 * One row's use over time. `most` is the height of the lane, and what goes over it is cut there. A gap is a time with no
 * reading: MoonVane or the computer was off, or the session wasn't there yet.
 */
export function Lane(props: { lane: Steps; of: "cpu" | "mb"; most: number; steps: number; label: string }) {
  const { lane, of, most, steps, label } = props;
  const values = lane.map((its) => its && its[of]);
  // A lone reading is a step wide, so it shows.
  const runs = stretches(values, most).map((points) => (points.length === 1 ? wide(points[0] ?? "", steps) : points));
  const xOf = (point: string | undefined) => point?.split(" ")[0] ?? "0";
  return (
    <svg
      className="kd-lane"
      viewBox={`0 0 ${Math.max(steps - 1, 1)} ${HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <path className="kd-lane-floor" d={`M0 ${HEIGHT}H${Math.max(steps - 1, 1)}`} />
      {runs.map((points) => (
        <g key={points[0]}>
          <path
            className="kd-lane-area"
            d={`M${xOf(points[0])} ${HEIGHT}L${points.join("L")}L${xOf(points.at(-1))} ${HEIGHT}Z`}
          />
          <path className="kd-lane-line" d={`M${points.join("L")}`} />
        </g>
      ))}
    </svg>
  );
}

/** One point drawn a step wide, to the left where there is no step after it. */
function wide(point: string, steps: number): string[] {
  const [x = "0", y = "0"] = point.split(" ");
  const from = Math.max(Math.min(Number(x), steps - 2), 0);
  return [`${from} ${y}`, `${from + 1} ${y}`];
}

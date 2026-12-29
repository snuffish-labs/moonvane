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
  const runs = stretches(values, most).map((points) =>
    points.length === 1 ? [...points, wider(points[0] ?? "")] : points,
  );
  const xOf = (point: string | undefined) => point?.split(" ")[0] ?? "0";
  return (
    <svg
      className="kd-lane"
      viewBox={`0 0 ${Math.max(steps - 1, 1)} ${HEIGHT}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <path className="kd-lane-floor" d={`M0 ${HEIGHT}H${steps}`} />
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

function wider(point: string): string {
  const [x = "0", y = "0"] = point.split(" ");
  return `${Number(x) + 1} ${y}`;
}

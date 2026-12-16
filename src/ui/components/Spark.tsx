import { MOON, PETAL_PATH, SMALL_MOON, SMALL_PETAL_PATH, SMALL_SPARK_PATH, SPARK_PATH } from "../spark-geometry.js";

/** working: the spinner Settings › Working spinner picked (spark.css reads it off the root). */
export type Spinner = "none" | "working" | "turn" | "twinkle" | "arc" | "orbit" | "breathe" | "ripple";

interface SparkProps {
  /** Rendered size in px. At 16 and below the Spark is drawn on a 16 grid with fuller points. */
  size?: number;
  /** none: the still Spark. working, or one working spinner by name. breathe: launch. ripple: one-shot arrival. */
  spinner?: Spinner;
  /** Names the Spark for assistive tech; without one it is decorative. */
  label?: string;
}

/** The Spark: app icon, working mark and brand. Star in --accent, moon in --spark-moon. */
export function Spark({ size = 16, spinner = "none", label }: SparkProps) {
  const small = size <= 16;
  const grid = small ? 16 : 100;
  const c = grid / 2;
  const moon = small ? SMALL_MOON : MOON;
  const shared = {
    className: "kd-spark",
    "data-spinner": spinner,
    width: size,
    height: size,
    viewBox: `0 0 ${grid} ${grid}`,
    focusable: "false",
  } as const;
  const body = (
    <>
      {spinner === "ripple" && (
        <>
          <circle className="kd-spark-ring kd-spark-move" cx={c} cy={c} r={grid * 0.46} strokeWidth={grid * 0.03} />
          <circle className="kd-spark-ring kd-spark-move" cx={c} cy={c} r={grid * 0.46} strokeWidth={grid * 0.03} />
        </>
      )}
      <g className="kd-spark-body kd-spark-move">
        <g className="kd-spark-turn kd-spark-move">
          <path className="kd-spark-star kd-spark-still" d={small ? SMALL_SPARK_PATH : SPARK_PATH} />
        </g>
        {(spinner === "twinkle" || spinner === "working") && (
          <g className="kd-spark-petals">
            {[0, 90, 180, 270].map((deg) => (
              <path
                key={deg}
                className="kd-spark-petal"
                d={small ? SMALL_PETAL_PATH : PETAL_PATH}
                transform={deg ? `rotate(${deg} ${c} ${c})` : undefined}
              />
            ))}
          </g>
        )}
        {(spinner === "arc" || spinner === "working") && (
          <g className="kd-spark-arc kd-spark-move">
            <path
              d={`M${c} ${c - grid * 0.44} A${grid * 0.44} ${grid * 0.44} 0 0 1 ${c + grid * 0.44} ${c}`}
              strokeWidth={grid * 0.1}
            />
          </g>
        )}
        <g className="kd-spark-orbit kd-spark-move">
          <circle className="kd-spark-moon" cx={moon.cx} cy={moon.cy} r={moon.r} />
        </g>
      </g>
    </>
  );
  return label ? (
    <svg {...shared} role="img" aria-label={label}>
      <title>{label}</title>
      {body}
    </svg>
  ) : (
    <svg {...shared} aria-hidden="true">
      {body}
    </svg>
  );
}

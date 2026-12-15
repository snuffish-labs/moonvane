import { MOON, PETAL_PATH, SPARK_PATH } from "../spark-geometry.js";

export type Spinner = "none" | "twinkle" | "orbit" | "breathe" | "ripple";

interface SparkProps {
  /** Rendered size in px. */
  size?: number;
  /** none: the still Spark. twinkle: working. orbit: working at 12–16px. breathe: launch. ripple: one-shot arrival. */
  spinner?: Spinner;
  /** Names the Spark for assistive tech; without one it is decorative. */
  label?: string;
}

/** The Spark: app icon, working mark and brand. Star in --accent, moon in --spark-moon. */
export function Spark({ size = 16, spinner = "none", label }: SparkProps) {
  const shared = {
    className: "kd-spark",
    "data-spinner": spinner,
    width: size,
    height: size,
    viewBox: "0 0 100 100",
    focusable: "false",
  } as const;
  const body = (
    <>
      {spinner === "ripple" && (
        <>
          <circle className="kd-spark-ring kd-spark-move" cx="50" cy="50" r="46" />
          <circle className="kd-spark-ring kd-spark-move" cx="50" cy="50" r="46" />
        </>
      )}
      <g className="kd-spark-body kd-spark-move">
        <path className="kd-spark-star kd-spark-still" d={SPARK_PATH} />
        {spinner === "twinkle" && (
          <g className="kd-spark-petals">
            {[0, 90, 180, 270].map((deg) => (
              <path
                key={deg}
                className="kd-spark-petal"
                d={PETAL_PATH}
                transform={deg ? `rotate(${deg} 50 50)` : undefined}
              />
            ))}
          </g>
        )}
        <g className="kd-spark-orbit kd-spark-move">
          <circle className="kd-spark-moon" cx={MOON.cx} cy={MOON.cy} r={MOON.r} />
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

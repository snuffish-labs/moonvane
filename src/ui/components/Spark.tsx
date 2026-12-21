import {
  CARDINAL_TICKS,
  CRESCENT_PATH,
  ORBIT_ARC_PATH,
  ORBIT_PIP,
  PIVOT,
  SMALL_CARDINAL_TICKS,
  SMALL_CRESCENT_PATH,
  SMALL_ORBIT_ARC_PATH,
  SMALL_ORBIT_PIP,
  SMALL_VANE_PATH,
  VANE_PATH,
} from "../spark-geometry.js";

/** working: the spinner Settings › Working spinner picked (spark.css reads it off the root). */
export type Spinner = "none" | "working" | "orbit" | "turn" | "twinkle" | "arc" | "breathe" | "ripple";

interface SparkProps {
  /** Rendered size in px. At 16 and below the Crescent Vane is drawn on a 16 grid with a fuller cut. */
  size?: number;
  /** none: still mark. working, or one working spinner by name. breathe: launch. ripple: one-shot arrival. */
  spinner?: Spinner;
  /** Names the mark for assistive tech; without one it is decorative. */
  label?: string;
}

const CUT = {
  small: {
    grid: 16,
    c: 8,
    crescent: SMALL_CRESCENT_PATH,
    vane: SMALL_VANE_PATH,
    orbitArc: SMALL_ORBIT_ARC_PATH,
    orbitPip: SMALL_ORBIT_PIP,
    ticks: SMALL_CARDINAL_TICKS,
    stroke: 1.5,
  },
  large: {
    grid: 100,
    c: 50,
    crescent: CRESCENT_PATH,
    vane: VANE_PATH,
    orbitArc: ORBIT_ARC_PATH,
    orbitPip: ORBIT_PIP,
    ticks: CARDINAL_TICKS,
    stroke: 7.5,
  },
} as const;

/** MoonVane's Crescent Vane: app icon, working mark and brand. Crescent in --accent, vane in --spark-moon. */
export function Spark({ size = 16, spinner = "none", label }: SparkProps) {
  const small = size <= 16;
  const cut = small ? CUT.small : CUT.large;
  const working = spinner === "working";
  const shared = {
    className: "kd-spark",
    "data-spinner": spinner,
    width: size,
    height: size,
    viewBox: `0 0 ${cut.grid} ${cut.grid}`,
    focusable: "false",
  } as const;
  const body = (
    <>
      {spinner === "ripple" && (
        <>
          <circle
            className="kd-spark-ring kd-spark-move"
            cx={cut.c}
            cy={cut.c}
            r={cut.grid * 0.44}
            strokeWidth={cut.grid * 0.035}
          />
          <circle
            className="kd-spark-ring kd-spark-move"
            cx={cut.c}
            cy={cut.c}
            r={cut.grid * 0.44}
            strokeWidth={cut.grid * 0.035}
          />
        </>
      )}
      <g className="kd-spark-body kd-spark-move">
        <g className="kd-spark-mark kd-spark-move">
          <path className="kd-spark-star kd-spark-still" d={cut.crescent} />
          <g className="kd-spark-vane">
            <path className="kd-spark-moon" d={cut.vane} />
            {!small && <circle className="kd-spark-star" cx={PIVOT.cx} cy={PIVOT.cy} r={PIVOT.r} />}
          </g>
        </g>
        {(spinner === "orbit" || working) && (
          <g className="kd-spark-orbit kd-spark-move">
            <path d={cut.orbitArc} strokeWidth={cut.stroke} />
            <circle cx={cut.orbitPip.cx} cy={cut.orbitPip.cy} r={cut.orbitPip.r} />
          </g>
        )}
        {(spinner === "twinkle" || working) && (
          <g className="kd-spark-petals">
            {cut.ticks.map((t) => (
              <rect
                key={`${t.x}-${t.y}`}
                className="kd-spark-petal"
                x={t.x}
                y={t.y}
                width={t.width}
                height={t.height}
                rx={t.rx}
              />
            ))}
          </g>
        )}
        {(spinner === "arc" || working) && (
          <g className="kd-spark-arc kd-spark-move">
            <path
              d={`M${cut.c} ${cut.c - cut.grid * 0.41} A${cut.grid * 0.41} ${cut.grid * 0.41} 0 0 1 ${cut.c + cut.grid * 0.41} ${cut.c}`}
              strokeWidth={cut.stroke}
            />
          </g>
        )}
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

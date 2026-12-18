import type { FirstRead, PictureProp, Scene } from "@kladler/azure-devops/protocol";
import type { ReactNode } from "react";
import { MOON, SPARK_PATH } from "../spark-geometry.js";

/** A scene word from the first read, or the empty states' pulls scene when there is none. */
type PictureScene = Scene | "pulls";
type Spot = PictureProp["spot"];

/** The still Spark on its halo at the top centre of the 240 × 120 grid, as every scene has it. */
const TOP = (
  <>
    <circle className="kd-empty-halo" cx={120} cy={24} r={16} />
    <g transform="translate(105 9) scale(0.3)">
      <path className="kd-spark-star" d={SPARK_PATH} />
      <circle className="kd-spark-moon" cx={MOON.cx} cy={MOON.cy} r={MOON.r} />
    </g>
  </>
);

/** The scenes of DESIGN.md › PR picture, in --line-frame strokes under the Spark. */
const SCENES: Record<PictureScene, ReactNode> = {
  // A path closed by a gate: a check that blocks.
  guard: (
    <>
      <circle className="kd-empty-dot" cx={40} cy={92} r={4} />
      <path className="kd-empty-stroke" d="M44 92H110C130 92 136 72 156 72M110 92H200" />
      <path className="kd-empty-stroke" data-dashed d="M164 72H196" />
      <circle className="kd-empty-stroke" cx={200} cy={72} r={4} />
      <path className="kd-empty-stroke" d="M156 60V84M164 60V84M152 66H168M152 78H168" />
      <circle className="kd-empty-dot" cx={204} cy={92} r={4} />
    </>
  ),
  // A fence: who or what is inside, and who stays out.
  scope: (
    <>
      <ellipse className="kd-empty-stroke" cx={120} cy={86} rx={58} ry={24} />
      <circle className="kd-empty-dot" cx={96} cy={94} r={3} />
      <circle className="kd-empty-dot" cx={146} cy={92} r={3} />
      <circle className="kd-empty-stroke" cx={206} cy={70} r={4} />
      <circle className="kd-empty-stroke" cx={30} cy={100} r={4} />
    </>
  ),
  // A broken line joined again.
  fix: (
    <>
      <circle className="kd-empty-dot" cx={40} cy={88} r={4} />
      <path
        className="kd-empty-stroke"
        d="M44 88H108M132 88H196M108 88C112 78 128 78 132 88M114 96L118 92M122 96L126 92"
      />
      <circle className="kd-empty-dot" cx={200} cy={88} r={4} />
    </>
  ),
  // A new branch grows off the main line.
  add: (
    <>
      <path className="kd-empty-stroke" d="M40 100H200M120 100C120 80 140 70 164 66" />
      <circle className="kd-empty-dot" cx={168} cy={66} r={4} />
    </>
  ),
  // A line that runs out: something taken away.
  remove: (
    <>
      <circle className="kd-empty-dot" cx={40} cy={88} r={4} />
      <path className="kd-empty-stroke" d="M44 88H120" />
      <path className="kd-empty-stroke" data-dashed d="M128 88H196" />
      <circle className="kd-empty-stroke" cx={200} cy={88} r={4} />
    </>
  ),
  // From one place to another: a rename or a move.
  move: (
    <>
      <circle className="kd-empty-stroke" data-dashed cx={60} cy={94} r={6} />
      <circle className="kd-empty-stroke" cx={180} cy={94} r={6} />
      <path className="kd-empty-stroke" d="M66 88C90 60 150 60 174 88M174 88L166 86M174 88L172 80" />
    </>
  ),
  // A tangle that comes out straight: a refactor.
  rework: (
    <>
      <path className="kd-empty-stroke" d="M40 90C52 66 66 112 80 90C94 68 104 106 116 90H200" />
      <circle className="kd-empty-dot" cx={204} cy={90} r={4} />
    </>
  ),
  // A row of rings, each ticked: mostly tests.
  tests: (
    <>
      {[80, 120, 160].map((cx) => (
        <circle key={cx} className="kd-empty-stroke" cx={cx} cy={88} r={9} />
      ))}
      <path className="kd-empty-stroke" d="M75 88L79 92L86 84M115 88L119 92L126 84M155 88L159 92L166 84" />
    </>
  ),
  // A page of lines: docs or text.
  docs: (
    <path
      className="kd-empty-stroke"
      d="M98 54H134L144 64V112H98ZM134 54V64H144M106 74H136M106 84H132M106 94H136M106 104H124"
    />
  ),
  // Sliders set: settings, pipelines, dependencies.
  config: (
    <>
      <path className="kd-empty-stroke" d="M90 58V110M120 58V110M150 58V110" />
      <circle className="kd-empty-dot" cx={90} cy={70} r={4} />
      <circle className="kd-empty-dot" cx={120} cy={96} r={4} />
      <circle className="kd-empty-dot" cx={150} cy={80} r={4} />
    </>
  ),
  // A dot with streaks behind it: performance.
  speed: (
    <>
      <path className="kd-empty-stroke" d="M60 80H150M84 88H162M70 96H150" />
      <circle className="kd-empty-dot" cx={176} cy={88} r={6} />
    </>
  ),
  // The empty states' pulls scene on this grid: branches that meet at the Spark, their ends filled.
  pulls: (
    <>
      <path className="kd-empty-stroke" d="M80 100C80 72 120 76 120 46M160 100C160 72 120 76 120 46" />
      <circle className="kd-empty-dot" cx={80} cy={100} r={4} />
      <circle className="kd-empty-dot" cx={160} cy={100} r={4} />
    </>
  ),
};

/** The kit's props on a 32 grid, in --accent strokes: the PR's own parts. */
const PROPS: Record<PictureProp["prop"], ReactNode> = {
  lock: (
    <>
      <rect x={9} y={15} width={14} height={11} rx={2} />
      <path d="M12 15V11a4 4 0 0 1 8 0V15" />
    </>
  ),
  key: (
    <>
      <circle cx={11} cy={16} r={5} />
      <path d="M16 16H26M22 16V20M25 16V19" />
    </>
  ),
  card: (
    <>
      <rect x={7} y={5} width={18} height={22} rx={2} />
      <path d="M11 11H21M11 16H19M11 21H20" />
    </>
  ),
  person: (
    <>
      <circle cx={16} cy={11} r={5} />
      <path d="M6 27C6 19 26 19 26 27" />
    </>
  ),
  people: (
    <>
      <circle cx={12} cy={11} r={4.5} />
      <path d="M3 26C3 19 21 19 21 26M20 19C25 18 29 21 29 26" />
      <circle cx={22} cy={12} r={3.5} />
    </>
  ),
  "arrow-back": <path d="M24 22C24 12 14 8 8 14M8 14L8 8M8 14L14 14" />,
  check: <path d="M8 17L13 22L24 10" />,
  cross: <path d="M9 9L23 23M23 9L9 23" />,
  gear: (
    <>
      <circle cx={16} cy={16} r={6} />
      <path d="M16 4V8M16 24V28M4 16H8M24 16H28M7.5 7.5L10.3 10.3M21.7 21.7L24.5 24.5M7.5 24.5L10.3 21.7M21.7 10.3L24.5 7.5" />
    </>
  ),
  shield: <path d="M16 4L26 8V15C26 21 21 26 16 28C11 26 6 21 6 15V8Z" />,
  page: <path d="M8 4H20L25 9V28H8ZM20 4V9H25" />,
  "eye-off": (
    <>
      <path d="M4 16C10 8 22 8 28 16C22 24 10 24 4 16Z" />
      <circle cx={16} cy={16} r={3.5} />
      <path d="M6 26L26 6" />
    </>
  ),
};

/** Where a prop's centre goes in each scene, clear of the scene's own lines and of the Spark. */
const SPOTS: Record<PictureScene, Record<Spot, [number, number]>> = {
  guard: { left: [40, 68], centre: [132, 58], right: [200, 50], above: [72, 32], below: [150, 108] },
  scope: { left: [32, 72], centre: [120, 80], right: [206, 70], above: [72, 32], below: [196, 106] },
  fix: { left: [40, 64], centre: [120, 60], right: [200, 64], above: [72, 32], below: [160, 108] },
  add: { left: [56, 80], centre: [96, 76], right: [196, 56], above: [72, 32], below: [218, 100] },
  remove: { left: [40, 64], centre: [120, 64], right: [200, 64], above: [72, 32], below: [160, 106] },
  move: { left: [44, 74], centre: [120, 86], right: [196, 74], above: [72, 32], below: [120, 108] },
  rework: { left: [56, 58], centre: [150, 68], right: [196, 68], above: [72, 32], below: [160, 108] },
  tests: { left: [40, 88], centre: [120, 60], right: [200, 88], above: [72, 32], below: [120, 110] },
  docs: { left: [70, 84], centre: [142, 104], right: [174, 82], above: [72, 32], below: [174, 108] },
  config: { left: [60, 84], centre: [180, 66], right: [184, 92], above: [72, 32], below: [60, 108] },
  speed: { left: [40, 88], centre: [120, 64], right: [206, 88], above: [72, 32], below: [120, 108] },
  pulls: { left: [44, 70], centre: [120, 84], right: [196, 70], above: [72, 32], below: [120, 108] },
};

/**
 * How far a second or third prop at one spot steps aside, so they sit side by side: toward the middle, except above,
 * where the middle is the Spark.
 */
const STEP = 24;

/**
 * The PR's picture on its Overview (DESIGN.md › PR picture): the first read's scene with its props at their spots,
 * or the pulls scene when there is no read or it has no scene. Decorative; the summary says what the PR does.
 */
export function PrPicture({ read }: { read: FirstRead | null }) {
  const drawn = read?.scene ?? "pulls";
  const props = read?.props ?? [];
  return (
    <svg
      id="ov-picture"
      className="kd-pr-picture"
      data-scene={drawn}
      viewBox="0 0 240 120"
      // A prop at the below spot reaches a few units past the grid's bottom edge; the column's padding takes it.
      overflow="visible"
      aria-hidden="true"
      focusable="false"
    >
      {TOP}
      {SCENES[drawn]}
      {props.map(({ prop, spot }, i) => {
        const [x, y] = SPOTS[drawn][spot];
        const before = props.slice(0, i).filter((p) => p.spot === spot).length;
        const dx = before * STEP * (x > 120 || spot === "above" ? -1 : 1);
        return (
          <g
            // biome-ignore lint/suspicious/noArrayIndexKey: one read's props, never reordered; a prop can repeat.
            key={i}
            className="kd-pr-picture-prop"
            data-prop={prop}
            data-spot={spot}
            transform={`translate(${x - 16 + dx} ${y - 16})`}
          >
            {PROPS[prop]}
          </g>
        );
      })}
    </svg>
  );
}

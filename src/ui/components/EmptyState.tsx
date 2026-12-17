import type { ReactNode } from "react";
import { MOON, SPARK_PATH } from "../spark-geometry.js";

/** calm: Needs you with nothing waiting. sessions: the sidebar with no sessions yet. */
type Scene = "calm" | "sessions";

/** The Spark on its halo, centred on (cx, cy) of the picture's 120 × 80 grid and scaled from its own 100 grid. */
function Spark({ cx, cy, scale, halo }: { cx: number; cy: number; scale: number; halo: number }) {
  return (
    <>
      <circle className="kd-empty-halo" cx={cx} cy={cy} r={halo} />
      <g transform={`translate(${cx - 50 * scale} ${cy - 50 * scale}) scale(${scale})`}>
        <path className="kd-spark-star" d={SPARK_PATH} />
        <circle className="kd-spark-moon" cx={MOON.cx} cy={MOON.cy} r={MOON.r} />
      </g>
    </>
  );
}

const SCENES: Record<Scene, ReactNode> = {
  // The Spark at rest over still water.
  calm: (
    <>
      <Spark cx={60} cy={32} scale={0.42} halo={22} />
      <path className="kd-empty-stroke" d="M20 62H100M38 70H82" />
    </>
  ),
  // The Spark over three idle rings: room for sessions.
  sessions: (
    <>
      <Spark cx={60} cy={28} scale={0.38} halo={19} />
      {[36, 60, 84].map((cx) => (
        <circle key={cx} className="kd-empty-stroke" cx={cx} cy={64} r={5} />
      ))}
    </>
  ),
};

/** A view's empty picture: the still Spark in an abstract scene. Decorative; the words beside it say what it means. */
export function EmptyPicture({ scene }: { scene: Scene }) {
  return (
    <svg className="kd-empty-picture" data-scene={scene} viewBox="0 0 120 80" aria-hidden="true" focusable="false">
      {SCENES[scene]}
    </svg>
  );
}

/** A view with nothing in it: its picture, one line in the view's words, and the action that fills it. */
export function EmptyState({ scene, line, children }: { scene: Scene; line: string; children: ReactNode }) {
  return (
    <div className="kd-empty">
      <EmptyPicture scene={scene} />
      <p className="kd-empty-text">{line}</p>
      {children}
    </div>
  );
}

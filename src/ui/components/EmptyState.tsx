import type { ReactNode } from "react";
import { CRESCENT_PATH, PIVOT, VANE_PATH } from "../spark-geometry.js";

/**
 * calm: Needs you with nothing waiting. sessions: the sidebar with no sessions yet. pulls: Pull requests with none
 * open; signed-out: before Azure DevOps is signed in. same: Review with no changes. back: a session to start again.
 * failed: a view that couldn't be drawn. agents: a session without subagents.
 */
type Scene = "calm" | "sessions" | "pulls" | "signed-out" | "same" | "back" | "failed" | "agents";

/** Two branches meeting under the Crescent Vane. */
const BRANCHES = "M30 72C30 56 60 60 60 46M90 72C90 56 60 60 60 46";

/** The Crescent Vane, on a halo unless it is 0, centred on (cx, cy) of the picture's 120 × 80 grid and scaled from its own 100 grid. */
function Spark({ cx, cy, scale, halo }: { cx: number; cy: number; scale: number; halo: number }) {
  return (
    <>
      {halo > 0 && <circle className="kd-empty-halo" cx={cx} cy={cy} r={halo} />}
      <g transform={`translate(${cx - 50 * scale} ${cy - 50 * scale}) scale(${scale})`}>
        <path className="kd-spark-star" d={CRESCENT_PATH} />
        <path className="kd-spark-moon" d={VANE_PATH} />
        <circle className="kd-spark-star" cx={PIVOT.cx} cy={PIVOT.cy} r={PIVOT.r} />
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
  // Branches that meet at the Spark, their ends filled: connected, with nothing open.
  pulls: (
    <>
      <Spark cx={60} cy={24} scale={0.36} halo={17} />
      <path className="kd-empty-stroke" d={BRANCHES} />
      <circle className="kd-empty-dot" cx={30} cy={72} r={3} />
      <circle className="kd-empty-dot" cx={90} cy={72} r={3} />
    </>
  ),
  // The same branches dashed, their ends hollow: not connected yet.
  "signed-out": (
    <>
      <Spark cx={60} cy={24} scale={0.36} halo={17} />
      <path className="kd-empty-stroke" data-dashed d={BRANCHES} />
      <circle className="kd-empty-stroke" cx={30} cy={72} r={3} />
      <circle className="kd-empty-stroke" cx={90} cy={72} r={3} />
    </>
  ),
  // Old and new side by side, line for line the same.
  same: (
    <>
      <Spark cx={60} cy={26} scale={0.38} halo={18} />
      <path className="kd-empty-stroke" data-bars d="M24 56H52M24 64H48M24 72H54M68 56H96M68 64H92M68 72H98" />
    </>
  ),
  // A circle that comes round to where it began, the Spark inside.
  back: (
    <>
      <path className="kd-empty-stroke" d="M84.2 26A28 28 0 1 1 60 12M55 7L60 12L55 17" />
      <Spark cx={60} cy={40} scale={0.4} halo={0} />
    </>
  ),
  // Calm's water broken up, and a cross where the Spark stands.
  failed: (
    <>
      <circle className="kd-empty-halo" cx={60} cy={32} r={22} />
      <path className="kd-empty-stroke" data-dashed d="M20 62H100M38 70H82" />
      <path className="kd-empty-cross" d="M52 24L68 40M68 24L52 40" />
    </>
  ),
  // Dashed lines from the Spark to three idle rings: none is started yet.
  agents: (
    <>
      <Spark cx={60} cy={32} scale={0.42} halo={22} />
      <path className="kd-empty-stroke" data-dashed d="M60 56V62M60 62H28V68M60 62V68M60 62H92V68" />
      {[28, 60, 92].map((cx) => (
        <circle key={cx} className="kd-empty-stroke" cx={cx} cy={72} r={4} />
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

/** A view with nothing in it: its picture, one line in the view's words, and the action that fills it, if any. */
export function EmptyState({ scene, line, children }: { scene: Scene; line: string; children?: ReactNode }) {
  return (
    <div className="kd-empty">
      <EmptyPicture scene={scene} />
      <p className="kd-empty-text">{line}</p>
      {children}
    </div>
  );
}

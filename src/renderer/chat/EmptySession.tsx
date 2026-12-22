// An empty session (CT10, board CT-state-empty): a sky over the message box, and under it what to start with and the
// ground. ChatColumn puts its log and message box between the two parts, so the box keeps its focus and draft when the
// first message turns the sky into a chat.

import type { ReactNode } from "react";
import { CRESCENT_PATH, PIVOT, VANE_PATH } from "../../ui/spark-geometry.js";
import { folderName, shortPath } from "../window/sessions.js";
import "./empty.css";

/** What the window gives an empty session. */
export interface EmptyActions {
  /** The session's folder. */
  cwd: string;
}

type Star = readonly [x: number, y: number, r: number];

/** The sky's specks; places in its 700 × 480 drawing. */
const DUST: readonly Star[] = [
  [356, 8, 1.5],
  [293, 156, 1],
  [406, 166, 1],
  [681, 345, 1.5],
  [693, 384, 1],
  [6, 424, 1],
  [18, 464, 1.5],
];

function Sky() {
  return (
    <svg className="kd-sky-picture" viewBox="0 0 700 480" aria-hidden="true" focusable="false">
      {DUST.map(([cx, cy, r]) => (
        <circle key={`${cx}-${cy}`} className="kd-sky-dust" cx={cx} cy={cy} r={r} />
      ))}
      <circle className="kd-sky-disc" cx={548} cy={138} r={125} />
      {Array.from({ length: 24 }, (_, i) => i * 15).map((turn) => (
        <path
          key={turn}
          className="kd-sky-tick"
          d={turn % 90 === 0 ? "M548 13V1" : "M548 13V8"}
          transform={`rotate(${turn} 548 138)`}
        />
      ))}
      <g transform="translate(422.5 13) scale(2.5)">
        <path className="kd-spark-star" d={CRESCENT_PATH} />
        <path className="kd-spark-moon" d={VANE_PATH} />
        <circle className="kd-spark-star" {...PIVOT} />
      </g>
    </svg>
  );
}

/** Over the message box: the Crescent Vane as the moon, and the question. */
export function EmptySky({ cwd }: EmptyActions) {
  return (
    <div className="kd-sky">
      <Sky />
      <h2 className="kd-sky-question">
        What’s next in <span>{folderName(cwd)}?</span>
      </h2>
      <p className="kd-sky-path">{shortPath(cwd)}</p>
    </div>
  );
}

/** What each starter is called, what it puts in the message box, and its drawing. */
const STARTERS: readonly { label: string; text: string; drawing: ReactNode }[] = [
  {
    label: "Explore layout options",
    text: "Compare two layout directions for ",
    drawing: <path d="M5 2.5H32V34H5ZM5 11.5H32M13.5 11.5V34M39.5 2.5H67.5V34H39.5ZM39.5 19.5H67.5M53 19.5V34" />,
  },
  {
    label: "Map this folder",
    text: "Explain how this directory is structured",
    drawing: (
      <path d="M10.5 1V32H24.5M10.5 8.5H24.5M10.5 19.5H24.5M24.5 4H44.5V13H24.5ZM24.5 15.5H36V23.5H24.5ZM24.5 28H36V36H24.5ZM36 19.5H40V30.5H49.5M49.5 26H64.5V34.5H49.5Z" />
    ),
  },
  {
    label: "Help me debug",
    text: "Help me trace why ",
    drawing: (
      <>
        <path d="M3.5 18H17.5L23.5 5L31.5 30.5L37.5 18H45M56 18H68.5" />
        <path className="kd-starter-break" d="M45.5 13L56 23.5M56 13L45.5 23.5" />
      </>
    ),
  },
];

/** Under the message box: the starters and the ground. */
export function EmptyMore({ onStarter }: { onStarter: (text: string) => void }) {
  return (
    <>
      <div className="kd-empty-more">
        <div className="kd-starters">
          {STARTERS.map(({ label, text, drawing }) => (
            <button key={label} type="button" className="kd-starter" onClick={() => onStarter(text)}>
              <svg width={72} height={38} viewBox="0 0 72 38" aria-hidden="true" focusable="false">
                {drawing}
              </svg>
              <strong>{label}</strong>
              <span>{text.replace(/ $/, "\u00a0…")}</span>
            </button>
          ))}
        </div>
      </div>
      <svg className="kd-ground" viewBox="0 0 700 134" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path className="kd-ground-far" d="M0 22Q87.5-22 175 22T350 22T525 22T700 22V134H0Z" />
        <path className="kd-ground-near" d="M0 66Q87.5 98 175 66T350 66T525 66T700 66V134H0Z" />
        <path className="kd-ground-front" d="M0 108Q87.5 90 175 108T350 108T525 108T700 108V134H0Z" />
      </svg>
    </>
  );
}

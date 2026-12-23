import type { ReactNode } from "react";
import { closeGap } from "../close-gap.js";

/** Where a file's name is split when it gets no room: its ending, from six letters before the extension, stays. */
export function fileNameCut(name: string): number {
  if (name.length <= 18) return name.length;
  const dot = name.lastIndexOf(".");
  return Math.max((dot > 0 ? dot : name.length) - 6, 8);
}

/**
 * A name on one line that gives way in its middle: with too little room, what is before `cut` ends in an ellipsis and
 * what is after it stays whole. `after` stands behind the name, and only while the whole name fits beside it.
 */
export function CutName({ name, cut, after }: { name: string; cut: number; after?: ReactNode }) {
  return (
    <span ref={closeGap} className="kd-cut">
      <span className="kd-cut-name">
        {cut > 0 && <span className="kd-cut-start">{name.slice(0, cut)}</span>}
        {cut < name.length && <span className="kd-cut-end">{name.slice(cut)}</span>}
      </span>
      {after}
    </span>
  );
}

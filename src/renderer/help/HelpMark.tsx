import { Suspense } from "react";
import { lazyView } from "../lazy-view.js";
import { useHelp } from "./helping.js";
import type { HelpPart } from "./parts.js";

// Few turn help on, so its texts stay out of the window's first paint.
const Mark = lazyView(async () => (await import("./Mark.js")).Mark);

/** The ? on a part of a view, while help is on (board HL-on). It goes last in the part's heading. */
export function HelpMark({ part }: { part: HelpPart }) {
  if (!useHelp()) return null;
  return (
    <Suspense fallback={null}>
      <Mark part={part} />
    </Suspense>
  );
}

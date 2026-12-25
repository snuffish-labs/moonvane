import { type ReactNode, Suspense, useRef, useState } from "react";
import { lazyView } from "../lazy-view.js";
import { Finding } from "./unfold.js";
import "./find.css";

// Needs you is in the first paint, which find has no part in.
const FindInPage = lazyView(async () => (await import("./FindInPage.js")).FindInPage);

/** A pane whose text ⌘F finds in: the box stands at its top right, over what scrolls in it. */
export function Findable({ children }: { children: ReactNode }) {
  const pane = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <div ref={pane} className="kd-findable">
      <Finding.Provider value={open}>{children}</Finding.Provider>
      <Suspense fallback={null}>
        <FindInPage pane={pane} open={open} onOpen={setOpen} />
      </Suspense>
    </div>
  );
}

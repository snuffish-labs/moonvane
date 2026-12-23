// The panels beside a review's diffs, threads and overview, and the dividers that size them (DESIGN.md › Layout).

import { type CSSProperties, type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { Divider } from "../../ui/components/Divider.js";
import { type PanelRange, usePanelSize } from "../panel-size.js";

/** A panel's widths in pixels, the name its width is kept under, and what its divider calls it. */
interface Panel extends PanelRange {
  name: string;
  what: string;
  side: "before" | "after";
}

const FILES: Panel = { name: "review-files", what: "file list", side: "before", usual: 300, min: 220, max: 480 };
const RAIL: Panel = { name: "review-rail", what: "context", side: "after", usual: 256, min: 220, max: 480 };
/** The Threads and Pushes lists. */
export const LIST: Panel = { name: "review-threads", what: "list", side: "before", usual: 364, min: 340, max: 560 };
export const OVERVIEW: Panel = {
  name: "review-overview",
  what: "your review",
  side: "after",
  usual: 260,
  min: 260,
  max: 480,
};
export const REVIEWERS: Panel = {
  name: "review-reviewers",
  what: "reviewers",
  side: "after",
  usual: 363,
  min: 220,
  max: 480,
};

/** What the diffs, or whatever else is beside the panels, keep. */
const MAIN = 600;

const within = ({ min, max }: PanelRange, width: number) => Math.max(min, Math.min(max, width));

/** The element's width, kept current; unlimited until it is drawn. */
function useWidth(root: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(Number.POSITIVE_INFINITY);
  // Before the first paint, so a panel too wide for its room doesn't show first.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // A session that isn't shown has no width: it keeps the layout it had.
    const measure = () => el.offsetWidth > 0 && setWidth(el.offsetWidth);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [root]);
  return width;
}

const PanelDivider = ({ panel, size }: { panel: Panel; size: ReturnType<typeof usePanelSize> }) => (
  <Divider {...size} className="kd-review-divider" what={panel.what} dir="row" side={panel.side} step={16} />
);

/** The one panel beside `root`'s content: the style that sets its width, for `root`, and its divider, for between the two. */
export function useSidePanel(root: RefObject<HTMLElement | null>, panel: Panel) {
  const size = usePanelSize(panel.name, { ...panel, max: within(panel, useWidth(root) - MAIN) });
  return {
    style: { "--panel-width": `${size.value}px` } as CSSProperties,
    divider: <PanelDivider panel={panel} size={size} />,
  };
}

/**
 * The diffs with the file list or walkthrough before them and the context rail after. Where they don't all fit, the
 * rail gives way first, then the list. The sizes live here, so a drag draws none of the diffs again.
 */
export function ReviewBody(props: {
  files: ReactNode;
  /** They stand beside the diffs, neither hidden nor over them. */
  filesShown: boolean;
  rail: ReactNode;
  railShown: boolean;
  children: ReactNode;
}) {
  const { files, filesShown, rail, railShown, children } = props;
  const root = useRef<HTMLDivElement>(null);
  const room = useWidth(root) - MAIN;
  const list = usePanelSize(FILES.name, FILES);
  const context = usePanelSize(RAIL.name, RAIL);
  const railWidth = within(RAIL, Math.min(context.value, room - (filesShown ? list.value : 0)));
  const listMax = within(FILES, room - (railShown ? railWidth : 0));
  const listWidth = Math.min(list.value, listMax);
  const railMax = within(RAIL, room - (filesShown ? listWidth : 0));
  return (
    <div
      ref={root}
      className="kd-review-body"
      style={{ "--files-width": `${listWidth}px`, "--rail-width": `${railWidth}px` } as CSSProperties}
    >
      {files}
      {filesShown && <PanelDivider panel={FILES} size={{ ...list, value: listWidth, max: listMax }} />}
      {children}
      {railShown && <PanelDivider panel={RAIL} size={{ ...context, value: railWidth, max: railMax }} />}
      {rail}
    </div>
  );
}

/** Content with one panel after it, whose drag draws neither again. */
export function WithSidePanel(props: { panel: Panel; className: string; aside: ReactNode; children: ReactNode }) {
  const { panel, className, aside, children } = props;
  const root = useRef<HTMLDivElement>(null);
  const { style, divider } = useSidePanel(root, panel);
  return (
    <div ref={root} className={className} style={style}>
      {children}
      {divider}
      {aside}
    </div>
  );
}

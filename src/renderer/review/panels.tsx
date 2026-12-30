// The panels beside a review's diffs, threads and overview, and the dividers that size them (DESIGN.md › Layout).

import { type CSSProperties, type ReactNode, type RefObject, useRef } from "react";
import { Divider } from "../../ui/components/Divider.js";
import { type PanelRange, usePanelSize, useWidth } from "../panel-size.js";

/** A panel's widths in pixels, the name its width is kept under, and what its divider calls it. */
export interface Panel extends PanelRange {
  name: string;
  what: string;
  side: "before" | "after";
}

const FILES: Panel = { name: "review-files", what: "file list", side: "before", usual: 300, min: 220, max: 480 };
const RAIL: Panel = { name: "review-rail", what: "context", side: "after", usual: 256, min: 220, max: 480 };
/** The Threads and Pushes lists. */
export const LIST: Panel = { name: "review-threads", what: "list", side: "before", usual: 364, min: 340, max: 560 };
/** The Pushes list of your own pull request, beside its reviewers. */
export const PUSHES: Panel = { name: "review-pushes", what: "list", side: "before", usual: 300, min: 300, max: 480 };
export const OVERVIEW: Panel = {
  name: "review-overview",
  what: "your review",
  side: "after",
  usual: 300,
  min: 240,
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

/** The Reviews panel of a pull request, on every tab of its review. */
export const REVIEWS: Panel = { name: "pull-reviews", what: "reviews", side: "after", usual: 360, min: 300, max: 560 };

/** What the diffs, or whatever else is beside the panels, keep. */
const MAIN = 600;

const within = ({ min, max }: PanelRange, width: number) => Math.max(min, Math.min(max, width));

/** The room `root` has for panels once the rest has its own; no limit until it is drawn. */
function useRoomBeside(root: RefObject<HTMLElement | null>): number {
  const width = useWidth(root);
  return width === 0 ? Number.POSITIVE_INFINITY : width - MAIN;
}

const PanelDivider = ({ panel, size }: { panel: Panel; size: ReturnType<typeof usePanelSize> }) => (
  <Divider {...size} className="kd-review-divider" what={panel.what} dir="row" side={panel.side} step={16} />
);

/** The one panel beside `root`'s content: the style that sets its width, for `root`, and its divider, for between the two. */
export function useSidePanel(root: RefObject<HTMLElement | null>, panel: Panel) {
  const size = usePanelSize(panel.name, { ...panel, max: within(panel, useRoomBeside(root)) });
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
  const room = useRoomBeside(root);
  const list = usePanelSize(FILES.name, FILES);
  const context = usePanelSize(RAIL.name, RAIL);
  // Up to where the rail is at its smallest: the rail makes way for a list that is dragged wider.
  const listMax = within(FILES, room - (railShown ? RAIL.min : 0));
  const listWidth = Math.min(list.value, listMax);
  const railMax = within(RAIL, room - (filesShown ? listWidth : 0));
  const railWidth = Math.min(context.value, railMax);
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

/** Content with one panel after it, whose drag draws neither again; the content alone while there is no `aside`. */
export function WithSidePanel(props: { panel: Panel; className: string; aside: ReactNode; children: ReactNode }) {
  const { panel, className, aside, children } = props;
  const root = useRef<HTMLDivElement>(null);
  const { style, divider } = useSidePanel(root, panel);
  return (
    <div ref={root} className={className} style={style}>
      {children}
      {aside && divider}
      {aside}
    </div>
  );
}

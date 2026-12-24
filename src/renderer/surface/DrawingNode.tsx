// The `drawing` primitive: a picture Claude wrote as SVG. Each checked element is made here, never put in as markup, and
// every colour is a role token (decision 0094).

import {
  bindDrawing,
  DRAWING_MOTION,
  type Drawing,
  type DrawingEl,
  type DrawingProblem,
  type DslNode,
  type DslValue,
  type EvalScope,
  parseDrawing,
} from "@moonvane/dsl";
import { Pause, Play, RotateCcw } from "lucide-react";
import {
  type CSSProperties,
  createElement,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { bodyOf, strOf } from "./data-primitives.js";
import { useTransientPending } from "./primitives.js";
import { Problem } from "./States.js";

/** A picture grows with a wide stage until its words are half again as large as they were drawn. */
const MOST_GROWTH = 1.5;
/** On a narrow stage it scrolls sideways rather than shrink its words past reading. */
const LEAST_SIZE = 0.75;

const COLOURS: ReadonlyMap<string, "fill" | "stroke" | "stopColor"> = new Map([
  ["fill", "fill"],
  ["stroke", "stroke"],
  ["stop-color", "stopColor"],
]);

/** React's name for an SVG attribute: `stroke-width` is `strokeWidth`. */
const reactName = (name: string): string => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** Every id, and what names one, starts with the drawing's own prefix, so two drawings on a page never meet. */
const ownValue = (name: string, value: string, own: string): string =>
  name === "id" ? `${own}${value}` : value.replace(/^(?:url\()?#/, (start) => `${start}${own}`);

function propsOf(el: DrawingEl, own: string): { style: CSSProperties } & Record<string, unknown> {
  const props: Record<string, unknown> = {};
  const style: CSSProperties = {};
  for (const [name, value] of Object.entries(el.attrs)) {
    // The `fill` of an animation says what happens when it ends.
    const colour = DRAWING_MOTION.includes(el.tag) ? undefined : COLOURS.get(name);
    const plain = value === "none" || value === "currentColor" || value.startsWith("url(");
    // A style also for the plain ones: the tile's own fill would win over an attribute.
    if (colour) style[colour] = plain ? ownValue(name, value, own) : `var(--${value})`;
    else if (name === "font-family") style.fontFamily = value === "mono" ? "var(--font-mono)" : "var(--font-ui)";
    else props[reactName(name)] = ownValue(name, value, own);
  }
  return { ...props, style };
}

/** How a drawing is drawn: its own prefix, whether without its animations, and what its buttons do, if they work. */
type Way = { own: string; still: boolean; onPress: ((action: DslValue) => void) | null };

/** What makes an element a button, for the pointer and the keyboard alike. */
function pressOf({ press }: DrawingEl, { onPress }: Way) {
  if (!press || !onPress) return {};
  const run = () => onPress(press.action);
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": press.label,
    className: "kd-surf-drawing-press",
    onClick: run,
    onKeyDown: (e: KeyboardEvent) => {
      // With ⌘ or Ctrl, Enter sends the surface.
      if ((e.key !== "Enter" && e.key !== " ") || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) run();
    },
  };
}

/** The key is its place, so an element stays the same one while the state around it changes. */
function elementOf(el: DrawingEl | string, way: Way, key: number): ReactNode {
  if (typeof el === "string") return el;
  if (way.still && DRAWING_MOTION.includes(el.tag)) return null;
  return createElement(
    el.tag,
    { key, ...propsOf(el, way.own), ...pressOf(el, way) },
    el.children.map((child, i) => elementOf(child, way, i)),
  );
}

type PictureProps = { svg: DrawingEl; width: number; title: string; alt: string; way: Way; ref: Ref<SVGSVGElement> };

function Picture({ svg, width, title, alt, way, ref }: PictureProps) {
  const { style, ...props } = propsOf(svg, way.own);
  const size = { minWidth: width * LEAST_SIZE, maxWidth: width * MOST_GROWTH };
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide drawing scrolls, and the keyboard needs to reach it
    <section className="kd-surf-flow-scroll" aria-label={title} tabIndex={0}>
      {/* An `img` hides what is in it, buttons too. */}
      <svg ref={ref} {...props} role={way.onPress ? "group" : "img"} aria-label={alt} style={{ ...style, ...size }}>
        {svg.children.map((child, i) => elementOf(child, way, i))}
      </svg>
    </section>
  );
}

/** `still` is how it stands with reduced motion and while Claude writes, `ended` how it stands once it has played. */
type Motion = "still" | "playing" | "paused" | "ended";

export const REDUCED = "(prefers-reduced-motion: reduce)";
const onReduced = (changed: () => void) => {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** The longest a timer can wait. */
const MAX_WAIT = 2 ** 31 - 1;

/**
 * Whether a drawing that moves for `moves` seconds plays. A new `body`, or another part of it `shown`, starts from the
 * beginning in the elements that are there, so a button in it keeps the focus.
 */
function useMotion(body: string, moves: number | null, shown: string) {
  const reduced = useSyncExternalStore(onReduced, () => window.matchMedia(REDUCED).matches);
  const [said, setSaid] = useState<Motion | null>(null);
  const [round, setRound] = useState(0);
  const now = `${shown} ${body}`;
  const [saidOf, setSaidOf] = useState(now);
  // What you pressed holds for what you saw. After Pause the next part stands still too, whole rather than half way in.
  if (saidOf !== now) {
    setSaidOf(now);
    setSaid(said === "paused" || said === "still" ? "still" : null);
  }
  const motion: Motion = moves === null ? "still" : (said ?? (reduced ? "still" : "playing"));
  const picture = useRef<SVGSVGElement>(null);
  const started = useRef("");
  useEffect(() => {
    const svg = picture.current;
    if (motion === "still") started.current = "";
    if (!svg || moves === null) return;
    if (motion === "paused") svg.pauseAnimations();
    if (motion !== "playing") return;
    svg.unpauseAnimations();
    const run = `${round} ${now}`;
    if (started.current !== run) svg.setCurrentTime(0);
    started.current = run;
    const wait = Math.min((moves - svg.getCurrentTime()) * 1000, MAX_WAIT);
    const timer = setTimeout(() => setSaid("ended"), wait);
    return () => clearTimeout(timer);
  }, [motion, moves, now, round]);
  const onMotion = (next: Motion) => {
    if (next === "playing" && motion !== "paused") setRound(round + 1);
    setSaid(next);
  };
  return { picture, motion, onMotion };
}

/** Stops a drawing, lets it go on, or plays one that has come to its end again. */
function PlayButton({ motion, onMotion }: { motion: Motion; onMotion: (next: Motion) => void }) {
  const plays = motion === "playing";
  const Mark = plays ? Pause : motion === "ended" ? RotateCcw : Play;
  return (
    <Button variant="quiet" onClick={() => onMotion(plays ? "paused" : "playing")}>
      <Mark className="kd-surf-icon" aria-hidden="true" />
      {plays ? "Pause" : motion === "ended" ? "Play again" : "Play"}
    </Button>
  );
}

/** Each thing that is wrong with a drawing, under what it means for the drawing. */
function Wrong({ title, problems }: { title: string; problems: DrawingProblem[] }) {
  return (
    <Problem title={title}>
      {problems.map(({ line, message }) => (
        <div key={`${line}:${message}`}>
          Line {line}: {message}
        </div>
      ))}
    </Problem>
  );
}

type DrawingProps = {
  node: DslNode;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
  streaming: boolean;
  pin: ReactNode;
  onPress: (action: DslValue) => void;
};

/** A drawing's body is its positional string, or else `value=`. One that can't be drawn says why. */
export function DrawingNode(props: DrawingProps) {
  const { node, scope, attrs, streaming, pin } = props;
  const body = bodyOf(node, scope);
  const read = useMemo(() => parseDrawing(body, streaming), [body, streaming]);
  if ("drawing" in read) return <Drawn {...props} body={body} drawing={read.drawing} />;
  if (streaming) return <div className="kd-surf-drawing kd-surf-muted">Drawing…</div>;
  const label = strOf(node.props.label, scope);
  return (
    <figure className="kd-surf-drawing" aria-label={label ?? strOf(node.props.alt, scope) ?? "Drawing"} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        {label && <span className="kd-surf-flow-title">{label}</span>}
        {pin}
      </figcaption>
      <Wrong title="Can't draw this:" problems={read.problems} />
    </figure>
  );
}

const NO_BUTTONS = "a button in a drawing works only when the drawing is written in the surface, and not in $data";

function Drawn(props: DrawingProps & { body: string; drawing: Drawing }) {
  const { node, scope, attrs, streaming, pin, onPress, body, drawing } = props;
  const label = strOf(node.props.label, scope);
  const alt = strOf(node.props.alt, scope) ?? label ?? "Drawing";
  const bound = bindDrawing(drawing.svg, scope);
  const { svg, shown, problems } = bound;
  const moves = streaming ? null : bound.moves;
  const { picture, motion, onMotion } = useMotion(body, moves, shown);
  // `$data` can hold what others wrote, and what a press does is only Claude's to say.
  const written = (node.args[0] ?? node.props.value)?.kind === "string";
  const buttons = drawing.presses.length > 0;
  const wrong = buttons && !written ? [{ line: 1, message: NO_BUTTONS }, ...problems] : problems;
  const [sending, send] = useTransientPending();
  const press = (action: DslValue) => {
    if (action.kind !== "call" || action.name !== "emit") return onPress(action);
    if (sending) return;
    send();
    onPress(action);
  };
  // Letters and digits only, since the id also stands inside `url(#…)`.
  const own = `d${useId().replace(/\W/g, "")}-`;
  return (
    <figure className="kd-surf-drawing" aria-label={label ?? alt} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        {label && <span className="kd-surf-flow-title">{label}</span>}
        {pin}
        {moves !== null && <PlayButton motion={motion} onMotion={onMotion} />}
      </figcaption>
      <Picture
        svg={svg}
        width={drawing.width}
        title={label ?? "Drawing"}
        alt={alt}
        way={{ own, still: motion === "still", onPress: buttons && written && !streaming ? press : null }}
        ref={picture}
      />
      {wrong.length > 0 && !streaming && <Wrong title="Left out of this drawing:" problems={wrong} />}
    </figure>
  );
}

// The `drawing` primitive: a picture Claude wrote as SVG. Each checked element is made here, never put in as markup, and
// every colour is a role token (decision 0094).

import {
  DRAWING_MOTION,
  type Drawing,
  type DrawingEl,
  type DslNode,
  type EvalScope,
  parseDrawing,
} from "@moonvane/dsl";
import { Pause, Play, RotateCcw } from "lucide-react";
import {
  type CSSProperties,
  createElement,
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

/** The key is its place: a changed drawing is a new one, and none of its elements keeps anything. */
function elementOf(el: DrawingEl | string, own: string, still: boolean, key: number): ReactNode {
  if (typeof el === "string") return el;
  if (still && DRAWING_MOTION.includes(el.tag)) return null;
  return createElement(
    el.tag,
    { key, ...propsOf(el, own) },
    el.children.map((child, i) => elementOf(child, own, still, i)),
  );
}

function Picture({ drawing, title, alt, own, still, ref }: PictureProps) {
  const { svg, width } = drawing;
  const { style, ...props } = propsOf(svg, own);
  const size = { minWidth: width * LEAST_SIZE, maxWidth: width * MOST_GROWTH };
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a wide drawing scrolls, and the keyboard needs to reach it
    <section className="kd-surf-flow-scroll" aria-label={title} tabIndex={0}>
      <svg ref={ref} {...props} role="img" aria-label={alt} style={{ ...style, ...size }}>
        {svg.children.map((child, i) => elementOf(child, own, still, i))}
      </svg>
    </section>
  );
}

type PictureProps = {
  drawing: Drawing;
  title: string;
  alt: string;
  own: string;
  /** Without its animations. */
  still: boolean;
  ref: Ref<SVGSVGElement>;
};

/** `still` is how it stands with reduced motion and while Claude writes, `ended` how it stands once it has played. */
type Motion = "still" | "playing" | "paused" | "ended";

const REDUCED = "(prefers-reduced-motion: reduce)";
const onReduced = (changed: () => void) => {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** The longest a timer can wait. */
const MAX_WAIT = 2 ** 31 - 1;

/** Whether a drawing that moves for `moves` seconds plays, and its round: how often it was started from the beginning. */
function useMotion(body: string, moves: number | null) {
  const reduced = useSyncExternalStore(onReduced, () => window.matchMedia(REDUCED).matches);
  // What you pressed holds for the drawing you saw, and not for the one Claude puts in its place.
  const [said, setSaid] = useState<{ body: string; motion: Motion } | null>(null);
  const [round, setRound] = useState(0);
  const motion: Motion = said?.body === body ? said.motion : reduced || moves === null ? "still" : "playing";
  const picture = useRef<SVGSVGElement>(null);
  // `round` has the wait start over when it is played again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const svg = picture.current;
    if (motion === "paused") svg?.pauseAnimations();
    if (motion !== "playing" || !svg || moves === null) return;
    svg.unpauseAnimations();
    const wait = Math.min((moves - svg.getCurrentTime()) * 1000, MAX_WAIT);
    const timer = setTimeout(() => setSaid({ body, motion: "ended" }), wait);
    return () => clearTimeout(timer);
  }, [motion, moves, body, round]);
  const onMotion = (next: Motion) => {
    if (next === "playing" && motion !== "paused") setRound(round + 1);
    setSaid({ body, motion: next });
  };
  return { picture, motion, round, onMotion };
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

/** A drawing's body is its positional string, or else `value=`. One that can't be drawn says why. */
export function DrawingNode({
  node,
  scope,
  attrs,
  streaming,
  pin,
}: {
  node: DslNode;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
  streaming: boolean;
  pin: ReactNode;
}) {
  const label = strOf(node.props.label, scope);
  const alt = strOf(node.props.alt, scope) ?? label ?? "Drawing";
  const body = bodyOf(node, scope);
  const read = useMemo(() => parseDrawing(body, streaming), [body, streaming]);
  const moves = !streaming && "drawing" in read ? read.drawing.moves : null;
  const { picture, motion, round, onMotion } = useMotion(body, moves);
  // Letters and digits only, since the id also stands inside `url(#…)`.
  const own = `d${useId().replace(/\W/g, "")}-`;

  if (streaming && "problems" in read) return <div className="kd-surf-drawing kd-surf-muted">Drawing…</div>;
  return (
    <figure className="kd-surf-drawing" aria-label={label ?? alt} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        {label && <span className="kd-surf-flow-title">{label}</span>}
        {pin}
        {moves !== null && <PlayButton motion={motion} onMotion={onMotion} />}
      </figcaption>
      {"problems" in read ? (
        <Problem title="Can't draw this:">
          {read.problems.map(({ line, message }) => (
            <div key={`${line}:${message}`}>
              Line {line}: {message}
            </div>
          ))}
        </Problem>
      ) : (
        // A new element for each round and each new body, since its animations start when it does.
        <Picture
          key={motion === "still" ? motion : `${round} ${body}`}
          drawing={read.drawing}
          title={label ?? "Drawing"}
          alt={alt}
          own={own}
          still={motion === "still"}
          ref={picture}
        />
      )}
    </figure>
  );
}

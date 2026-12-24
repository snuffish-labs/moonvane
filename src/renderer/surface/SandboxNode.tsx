// The `sandbox` primitive: a page Claude wrote, with its own script, in a frame that is sealed off from the window
// (decision 0095). Main serves it under a policy of its own, and MoonVane and it only send each other messages.

import figtree400 from "@fontsource/figtree/files/figtree-latin-400-normal.woff2?url";
import figtree600 from "@fontsource/figtree/files/figtree-latin-600-normal.woff2?url";
import mono400 from "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url";
import { DRAWING_COLOURS, type DslNode, type EvalScope } from "@moonvane/dsl";
import { RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DrawingEnd } from "../../main/app/drawing-guard.js";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { REDUCED } from "./DrawingNode.js";
import { bodyOf, strOf } from "./data-primitives.js";
import { Problem } from "./States.js";

const LEAST_HEIGHT = 80;
/** A taller page scrolls inside its frame, so a drawing that grows for ever doesn't take the stage with it. */
const MOST_HEIGHT = 900;

/** How MoonVane looks where the drawing stands: each role token's colour now, and what the user asked for. */
type Look = { colours: Record<string, string>; scheme: "light" | "dark"; reducedMotion: boolean };

function lookOf(place: Element): Look {
  const probe = place.appendChild(document.createElement("i"));
  const colourOf = (value: string): string => {
    probe.style.color = value;
    return getComputedStyle(probe).color;
  };
  const colours = Object.fromEntries(DRAWING_COLOURS.map((name) => [`--${name}`, colourOf(`var(--${name})`)]));
  // `color-scheme` reads back as it is written, "light dark", so this asks which of the two is showing.
  const scheme = colourOf("light-dark(white, black)") === colourOf("white") ? "light" : "dark";
  probe.remove();
  return { colours, scheme, reducedMotion: matchMedia(REDUCED).matches };
}

/** Runs in the frame, before anything of Claude's. */
function insideFrame(first: Look, mostHeight: number): void {
  const moonvane = { reducedMotion: first.reducedMotion };
  Object.assign(window, { moonvane });
  const wear = ({ colours, scheme, reducedMotion }: Look) => {
    const { style } = document.documentElement;
    for (const [name, colour] of Object.entries(colours)) style.setProperty(name, colour);
    style.colorScheme = scheme;
    moonvane.reducedMotion = reducedMotion;
  };
  wear(first);
  addEventListener("message", (e) => {
    if (e.source !== parent) return;
    wear(e.data);
    dispatchEvent(new Event("moonvane-look"));
  });
  addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") parent.postMessage({ leave: true }, "*");
    },
    true,
  );
  addEventListener("click", (e) => {
    // Nothing opens from here, and Chromium puts an error page in the drawing's place when a link tries.
    const link = e.target instanceof Element ? e.target.closest("a") : null;
    if (link && !link.getAttribute("href")?.startsWith("#")) e.preventDefault();
  });
  addEventListener("DOMContentLoaded", () => {
    const root = document.documentElement;
    // Until it is too tall, the page has no scrollbar: one that shows while the frame grows makes the page narrower,
    // a picture in it lower, and the frame then stops at a height that needs the scrollbar.
    root.style.overflowY = "hidden";
    const tell = () => {
      const sidewaysBar = innerHeight - root.clientHeight;
      const height = root.offsetHeight + sidewaysBar;
      if (height > mostHeight) root.style.overflowY = "auto";
      parent.postMessage({ height }, "*");
    };
    new ResizeObserver(tell).observe(root);
  });
}

const fontFace = (family: string, weight: number, url: string): string =>
  `@font-face{font-family:"${family}";font-weight:${weight};src:url("/font/${url.split("/").at(-1)}")}`;

const FIRST_STYLE = [
  fontFace("Figtree", 400, figtree400),
  fontFace("Figtree", 600, figtree600),
  fontFace("JetBrains Mono", 400, mono400),
  ':root{--font-ui:"Figtree",system-ui,sans-serif;--font-mono:"JetBrains Mono",ui-monospace,monospace}',
  "body{margin:0;font:13px/1.5 var(--font-ui);color:var(--fg)}",
].join("\n");

const addressOf = (id: string, body: string, look: Look): string => {
  const page = `<!doctype html><meta charset="utf-8"><style>${FIRST_STYLE}</style><script>(${insideFrame})(${JSON.stringify(look)},${MOST_HEIGHT})</script><body>${body}`;
  return `drawing://${id}/?page=${encodeURIComponent(page)}`;
};

type SandboxProps = {
  node: DslNode;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
  streaming: boolean;
  pin: ReactNode;
};

export function SandboxNode(props: SandboxProps) {
  const body = bodyOf(props.node, props.scope);
  // Another page is another drawing, which hasn't ended.
  return <CodeDrawing key={body} {...props} body={body} />;
}

const WHY: Record<DrawingEnd, string> = {
  memory: "it used more than 400 MB of memory.",
  busy: "it kept the processor busy for 10 seconds.",
  crashed: "it crashed.",
};

/** A page while it runs, and once it ended without being asked to, why and a way to run it again. */
function CodeDrawing({ node, scope, attrs, streaming, pin, body }: SandboxProps & { body: string }) {
  const label = strOf(node.props.label, scope) ?? "Drawing";
  const [ended, setEnded] = useState<DrawingEnd>();
  return (
    <figure className="kd-surf-drawing" aria-label={label} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        <span className="kd-surf-flow-title">{label}</span>
        {ended && (
          <Button variant="quiet" onClick={() => setEnded(undefined)}>
            <RotateCcw className="kd-surf-icon" aria-hidden="true" />
            Start again
          </Button>
        )}
        {pin}
      </figcaption>
      {streaming ? (
        <div className="kd-surf-muted">Drawing…</div>
      ) : ended ? (
        <Problem title={ended === "crashed" ? "This drawing ended:" : "MoonVane stopped this drawing:"}>
          {WHY[ended]}
        </Problem>
      ) : (
        <CodeFrame label={label} body={body} onEnd={setEnded} />
      )}
    </figure>
  );
}

/** One page in its frame. The page is made once: a new look reaches it as a message, so it keeps what it is doing. */
function CodeFrame({ label, body, onEnd }: { label: string; body: string; onEnd: (why: DrawingEnd) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(LEAST_HEIGHT);
  const [src, setSrc] = useState<string>();
  // Not `useId`: each session's view counts its own from the start, and two drawings with one host share a process.
  const [id] = useState(() => `d-${crypto.randomUUID()}`);

  useLayoutEffect(() => {
    if (place.current) setSrc(addressOf(id, body, lookOf(place.current)));
  }, [id, body]);

  useEffect(() => {
    const onMessage = (e: MessageEvent<unknown>) => {
      if (e.source === null || e.source !== frame.current?.contentWindow) return;
      const said = e.data;
      if (typeof said !== "object" || said === null) return;
      if ("leave" in said) frame.current?.blur();
      if (!("height" in said) || !Number.isFinite(said.height)) return;
      setHeight(Math.min(MOST_HEIGHT, Math.max(LEAST_HEIGHT, Math.ceil(Number(said.height)))));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => bridge().onDrawingEnded((host, why) => host === id && onEnd(why)), [id, onEnd]);

  useEffect(() => {
    const send = () => {
      // The frame's origin is opaque, so no other target reaches it; the frame's own page is all it can hold.
      if (place.current) frame.current?.contentWindow?.postMessage(lookOf(place.current), "*");
    };
    const asked = [matchMedia("(prefers-color-scheme: dark)"), matchMedia(REDUCED)];
    for (const query of asked) query.addEventListener("change", send);
    // The accent changes in another window, the Settings one.
    window.addEventListener("focus", send);
    return () => {
      for (const query of asked) query.removeEventListener("change", send);
      window.removeEventListener("focus", send);
    };
  }, []);

  return (
    <div ref={place}>
      {src && (
        <iframe
          ref={frame}
          className="kd-surf-sandbox"
          title={label}
          src={src}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          style={{ height }}
        />
      )}
    </div>
  );
}

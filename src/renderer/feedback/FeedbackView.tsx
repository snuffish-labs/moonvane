import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import { type FeedbackReport, type FeedbackSent, MAX_POINTS, type Mark, type Point } from "../../feedback.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { modKey, typing } from "../keys.js";
import { anchorOf, arrowHead } from "./draw.js";
import "./feedback.css";

type Tool = Mark["kind"];

const TOOLS: readonly { tool: Tool; label: string; key: string }[] = [
  { tool: "pin", label: "Pin", key: "C" },
  { tool: "box", label: "Box", key: "B" },
  { tool: "pen", label: "Pen", key: "P" },
  { tool: "arrow", label: "Arrow", key: "A" },
];
const NAMES = { pin: "Pin", box: "Box", pen: "Pen", arrow: "Arrow" } as const;
/** Smaller drags are taken as clicks, not boxes or arrows, as in vc's Draw. */
const MIN_BOX = 8;
const MIN_ARROW = 12;
/** A pen stroke keeps a point only this far from the last one, in screenshot pixels. */
const PEN_STEP = 3;

/** A box from two corners in any order; null when it is too small to be meant. */
export function boxOf(a: Point, b: Point): Mark | null {
  const w = Math.abs(a[0] - b[0]);
  const h = Math.abs(a[1] - b[1]);
  if (w < MIN_BOX && h < MIN_BOX) return null;
  return { kind: "box", x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w, h, note: "" };
}

/** An arrow from where the drag began to where it is; null when it is too short to be meant. */
export function arrowOf(from: Point, to: Point): Mark | null {
  return Math.hypot(to[0] - from[0], to[1] - from[1]) < MIN_ARROW ? null : { kind: "arrow", from, to, note: "" };
}

/** The stroke with `p` added, unless it is too close to the last point or the stroke is full. */
export function extend(points: Point[], p: Point): Point[] {
  const last = points.at(-1);
  if (points.length >= MAX_POINTS || (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < PEN_STEP)) return points;
  return [...points, p];
}

/** What a drag from `start` to `p` makes with `tool`, so far. */
function dragged(tool: Tool, start: Point, p: Point, sofar: Mark | null): Mark | null {
  if (tool === "box") return boxOf(start, p);
  if (tool === "arrow") return arrowOf(start, p);
  const points = sofar?.kind === "pen" ? sofar.points : [start];
  return { kind: "pen", points: extend(points, p), note: "" };
}

/**
 * What a key does here: ⌘↵ sends, even from a text field; ⌘Z undoes the last mark and a tool's letter picks it, but
 * not while typing, where they are the field's own.
 */
function keyOf(e: KeyboardEvent, mac: boolean): "send" | "undo" | Tool | null {
  const mod = mac ? e.metaKey : e.ctrlKey;
  if (mod && e.key === "Enter") return "send";
  if (typing(e.target) || e.altKey) return null;
  if (mod) return !e.shiftKey && e.key.toLowerCase() === "z" ? "undo" : null;
  return TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase())?.tool ?? null;
}

export type FeedbackViewProps = {
  mac: boolean;
  /** The window as main captured it, a PNG data URL. */
  shot: string;
  /** Where the window was, such as "Review · Fix sheet height". */
  view: string;
  /** The folder feedback is saved in, home as `~`. */
  folder: string;
  /** The screenshot with the marks drawn on it, as a PNG data URL. */
  draw: (shot: HTMLImageElement, marks: Mark[]) => string;
  send: (report: FeedbackReport) => Promise<FeedbackSent>;
  onSent: (sent: FeedbackSent) => void;
  /** The repository issues are filed in. */
  repo: string;
  onClose: () => void;
};

/**
 * Send feedback (plan step 8, board *Send feedback*): the frozen window with Pin, Box, Pen and Arrow marks, each with a numbered
 * note, "What happened?", and what Klådler adds for Claude. Mounted while open, so each open starts empty.
 */
export function FeedbackView(props: FeedbackViewProps) {
  const { mac, shot, view, folder } = props;
  const [tool, setTool] = useState<Tool>("pin");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const [summary, setSummary] = useState("");
  const [add, setAdd] = useState({ view: true, version: true, logs: true, original: false });
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  const start = useRef<Point | null>(null);
  const [drag, setDrag] = useState<Mark | null>(null);
  // The screenshot's own size, once it has loaded: marks are kept in its pixels and drawn in percent of it.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  const canSend = summary.trim() !== "" && !sending;
  const doSend = async () => {
    const img = image.current;
    if (!canSend || !img) return;
    setSending(true);
    setError(null);
    try {
      const sent = await props.send({
        summary,
        view: add.view ? view : null,
        marks,
        marked: props.draw(img, marks),
        original: add.original ? shot : null,
        version: add.version,
        logs: add.logs,
      });
      props.onSent(sent);
    } catch (err) {
      setError(`Couldn't save the feedback: ${err instanceof Error ? err.message : String(err)}`);
      setSending(false);
    }
  };
  const sendNow = useRef(doSend);
  sendNow.current = doSend;
  const undo = () => {
    setMarks((m) => m.slice(0, -1));
    setOpen(null);
  };
  const undoNow = useRef(undo);
  undoNow.current = undo;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const act = keyOf(e, mac);
      if (act === null) return;
      if (act === "send" || act === "undo") e.preventDefault();
      if (act === "send") void sendNow.current();
      else if (act === "undo") undoNow.current();
      else setTool(act);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac]);

  /** Where a pointer is on the screenshot, in the screenshot's own pixels. */
  const at = (e: PointerEvent): Point => {
    const img = image.current;
    if (!img) throw new Error("The screenshot isn't shown");
    const r = img.getBoundingClientRect();
    const scale = img.naturalWidth / r.width;
    return [Math.round((e.clientX - r.left) * scale), Math.round((e.clientY - r.top) * scale)];
  };
  const put = (mark: Mark) => {
    setMarks((m) => [...m, mark]);
    setOpen(marks.length);
  };
  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // Keeps focus where it goes next (a new pin's note) instead of on the screenshot the button went down on.
    e.preventDefault();
    const p = at(e);
    if (tool === "pin") return put({ kind: "pin", x: p[0], y: p[1], w: 0, h: 0, note: "" });
    start.current = p;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const from = start.current;
    if (from) setDrag((sofar) => dragged(tool, from, at(e), sofar));
  };
  const onUp = (e: PointerEvent) => {
    const from = start.current;
    if (!from) return;
    const made = dragged(tool, from, at(e), drag);
    start.current = null;
    setDrag(null);
    if (made && (made.kind !== "pen" || made.points.length >= 2)) put(made);
  };
  const note = (i: number, text: string) =>
    setMarks((m) => m.map((mark, j) => (j === i ? { ...mark, note: text } : mark)));
  const remove = (i: number) => {
    setMarks((m) => m.filter((_, j) => j !== i));
    setOpen(null);
  };
  // ↵ keeps the mark as it is; Esc keeps it only if its note says something.
  const close = (i: number, drop: boolean) => (drop && !marks[i]?.note.trim() ? remove(i) : setOpen(null));

  // Pins and boxes are placed in percent of the screenshot; a stroke or arrow places only its number.
  const pct = (m: Mark) => {
    if (!size) return undefined;
    const [x, y] = m.kind === "pin" || m.kind === "box" ? [m.x, m.y] : anchorOf(m);
    const [w, h] = m.kind === "box" ? [m.w, m.h] : [0, 0];
    return {
      left: `${(x / size.w) * 100}%`,
      top: `${(y / size.h) * 100}%`,
      width: `${(w / size.w) * 100}%`,
      height: `${(h / size.h) * 100}%`,
    };
  };

  // Not dismissible: Escape belongs to the marks' notes, and a stray press would lose the marks. ⇧⌘F or Cancel closes.
  return (
    <Dialog open dismissible={false} onOpenChange={(next) => !next && props.onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-feedback" aria-label="Send feedback" initialFocus=".kd-feedback-summary">
        <header className="kd-feedback-bar">
          <h2 className="kd-feedback-title">Send feedback</h2>
          <span className="kd-feedback-where">on {view}</span>
          <RadioGroup
            className="kd-segmented kd-feedback-tools"
            aria-label="Marking tool"
            value={tool}
            onValueChange={(v) => setTool(TOOLS.find((t) => t.tool === v)?.tool ?? "pin")}
          >
            {TOOLS.map((t) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={t.tool} className="kd-segment">
                <Radio value={t.tool} className="kd-sr-only" />
                {t.label}
                <Kbd keys={t.key} />
              </label>
            ))}
          </RadioGroup>
          <Button variant="quiet" kbd={modKey(mac, "Z")} disabled={marks.length === 0} onClick={undo}>
            Undo
          </Button>
          <Button variant="secondary" kbd={modKey(mac, "F", true)} onClick={props.onClose}>
            Cancel
          </Button>
        </header>
        <div className="kd-feedback-body">
          <main className="kd-feedback-stage">
            <div className="kd-feedback-shot" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
              <img
                ref={image}
                src={shot}
                alt="The window when you asked to send feedback"
                draggable={false}
                onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              />
              {size && <Ink size={size} marks={drag?.kind === "box" ? marks : drag ? [...marks, drag] : marks} />}
              {marks.map((m, i) => (
                <MarkView
                  // biome-ignore lint/suspicious/noArrayIndexKey: a mark's number is its place in the list.
                  key={i}
                  mark={m}
                  n={i + 1}
                  style={pct(m)}
                  open={open === i}
                  onOpen={() => setOpen(i)}
                  onNote={(text) => note(i, text)}
                  onClose={(drop) => close(i, drop)}
                  onRemove={() => remove(i)}
                />
              ))}
              {drag?.kind === "box" && <div className="kd-feedback-box" style={pct(drag)} />}
            </div>
          </main>
          <aside className="kd-feedback-side">
            <div className="kd-feedback-scroll">
              <label className="kd-sheet-field">
                <span className="kd-feedback-label">What happened?</span>
                <textarea
                  className="kd-sheet-message kd-feedback-summary"
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                />
              </label>
              <section aria-label="On the screenshot">
                <h3 className="kd-feedback-cap">On the screenshot · {marks.length}</h3>
                {marks.length === 0 && (
                  <p className="kd-sheet-note">
                    Click to pin a note, or pick Box, Pen or Arrow and drag on the screenshot.
                  </p>
                )}
                <ol className="kd-feedback-marks">
                  {marks.map((m, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a mark's number is its place in the list.
                    <li key={i}>
                      <button type="button" className="kd-feedback-item" onClick={() => setOpen(i)}>
                        <span className="kd-feedback-num">{i + 1}</span>
                        <span className="kd-feedback-text">
                          <span className="kd-feedback-kind">{NAMES[m.kind]}</span>
                          <span className={m.note.trim() ? undefined : "kd-feedback-empty"}>
                            {m.note.trim() || "No note"}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
              <section aria-label="Added for Claude">
                <h3 className="kd-feedback-cap">Added for Claude</h3>
                <Include label="The view" value={view} on={add.view} set={(on) => setAdd({ ...add, view: on })} />
                <Include
                  label="Version"
                  value="Klådler's version and commit, and the system"
                  on={add.version}
                  set={(on) => setAdd({ ...add, version: on })}
                />
                <Include
                  label="Sessions and recent logs"
                  value="Each session's state, and the end of main.log"
                  on={add.logs}
                  set={(on) => setAdd({ ...add, logs: on })}
                />
                <Include
                  label="The screenshot without marks"
                  value="original.png"
                  on={add.original}
                  set={(on) => setAdd({ ...add, original: on })}
                />
                <p className="kd-sheet-note">Your home folder shows as ~, and keys and tokens are taken out.</p>
              </section>
            </div>
            <footer className="kd-feedback-foot">
              {error && (
                <p className="kd-sheet-note kd-sheet-error" role="alert">
                  {error}
                </p>
              )}
              <p className="kd-sheet-note">
                Saved in <span className="kd-feedback-path">{folder}</span> and filed as an issue in{" "}
                <span className="kd-feedback-path">{props.repo}</span>, labelled{" "}
                <span className="kd-feedback-path">feedback</span>.
              </p>
              <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!canSend} onClick={() => void doSend()}>
                Send feedback
              </Button>
            </footer>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A pen stroke's or an arrow's line as SVG points; null for marks drawn another way. */
function inkOf(m: Mark, k: number): string | null {
  if (m.kind === "pen") return m.points.join(" ");
  if (m.kind !== "arrow") return null;
  const [a, b] = arrowHead(m.from, m.to, k);
  return `${m.from} ${m.to} ${a} ${m.to} ${b}`;
}

/** Pen strokes and arrows, drawn over the screenshot in its own pixels. */
function Ink({ size, marks }: { size: { w: number; h: number }; marks: Mark[] }) {
  const k = size.w / window.innerWidth;
  return (
    <svg className="kd-feedback-ink" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden="true">
      {marks.map((m, i) => {
        const points = inkOf(m, k);
        // biome-ignore lint/suspicious/noArrayIndexKey: a mark's number is its place in the list.
        return points && <polyline key={i} points={points} />;
      })}
    </svg>
  );
}

function Include(p: { label: string; value: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <label className="kd-feedback-include">
      <input type="checkbox" checked={p.on} onChange={(e) => p.set(e.target.checked)} />
      <span className="kd-feedback-text">
        <span>{p.label}</span>
        <span className="kd-feedback-value">{p.value}</span>
      </span>
    </label>
  );
}

type MarkViewProps = {
  mark: Mark;
  n: number;
  style: { left: string; top: string; width: string; height: string } | undefined;
  open: boolean;
  onOpen: () => void;
  onNote: (text: string) => void;
  /** `drop`: Esc, which takes out a mark with no note. */
  onClose: (drop: boolean) => void;
  onRemove: () => void;
};

/** A mark on the screenshot: its number, the box's edge, and its note card while open. */
function MarkView({ mark, n, style, open, onOpen, onNote, onClose, onRemove }: MarkViewProps) {
  const name = `${NAMES[mark.kind]} ${n}`;
  return (
    <div className={`kd-feedback-mark kd-feedback-${mark.kind === "box" ? "box" : "pin"}`} style={style}>
      <button
        type="button"
        className="kd-feedback-num"
        aria-label={name}
        aria-expanded={open}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={onOpen}
      >
        {n}
      </button>
      {open && (
        <div className="kd-feedback-note" onPointerDown={(e) => e.stopPropagation()}>
          <div className="kd-feedback-note-head">
            <span className="kd-feedback-kind">{name}</span>
            <Button variant="quiet" onClick={onRemove}>
              Remove
            </Button>
          </div>
          <textarea
            className="kd-sheet-message"
            aria-label={`Note for ${name}`}
            rows={2}
            // biome-ignore lint/a11y/noAutofocus: the note is what a new mark is for.
            autoFocus
            value={mark.note}
            onChange={(e) => onNote(e.target.value)}
            onKeyDown={(e) => {
              if ((e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) || e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onClose(e.key === "Escape");
              }
            }}
          />
          <span className="kd-feedback-hint">↵ keeps it · Esc drops an empty note</span>
        </div>
      )}
    </div>
  );
}

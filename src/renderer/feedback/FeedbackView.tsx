import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import type { FeedbackReport, Mark } from "../../feedback.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { modKey, typing } from "../keys.js";
import "./feedback.css";

type Tool = Mark["kind"];
type Point = { x: number; y: number };

const TOOLS: readonly { tool: Tool; label: string; key: string }[] = [
  { tool: "pin", label: "Pin", key: "C" },
  { tool: "box", label: "Box", key: "B" },
];
const NAMES = { pin: "Pin", box: "Box" } as const;
/** Smaller drags are taken as clicks, not boxes, as in vc's Draw. */
const MIN_BOX = 8;

/** A box from two corners in any order; null when it is too small to be meant. */
export function boxOf(a: Point, b: Point): Mark | null {
  const w = Math.abs(a.x - b.x);
  const h = Math.abs(a.y - b.y);
  if (w < MIN_BOX && h < MIN_BOX) return null;
  return { kind: "box", x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w, h, note: "" };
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
  send: (report: FeedbackReport) => Promise<string>;
  onSent: (folder: string) => void;
  onClose: () => void;
};

/**
 * Send feedback (plan step 8, board *Send feedback*): the frozen window with Pin and Box marks, each with a numbered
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = mac ? e.metaKey : e.ctrlKey;
      if (mod && e.key === "Enter") {
        e.preventDefault();
        void sendNow.current();
        return;
      }
      if (mod || e.altKey || typing(e.target)) return;
      const picked = TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
      if (picked) setTool(picked.tool);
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
    return { x: Math.round((e.clientX - r.left) * scale), y: Math.round((e.clientY - r.top) * scale) };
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
    if (tool === "pin") return put({ kind: "pin", x: p.x, y: p.y, w: 0, h: 0, note: "" });
    start.current = p;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (start.current) setDrag(boxOf(start.current, at(e)));
  };
  const onUp = (e: PointerEvent) => {
    if (!start.current) return;
    const box = boxOf(start.current, at(e));
    start.current = null;
    setDrag(null);
    if (box) put(box);
  };
  const note = (i: number, text: string) =>
    setMarks((m) => m.map((mark, j) => (j === i ? { ...mark, note: text } : mark)));
  const remove = (i: number) => {
    setMarks((m) => m.filter((_, j) => j !== i));
    setOpen(null);
  };
  const close = (i: number) => (marks[i]?.note.trim() ? setOpen(null) : remove(i));

  const pct = (m: Mark) =>
    size
      ? {
          left: `${(m.x / size.w) * 100}%`,
          top: `${(m.y / size.h) * 100}%`,
          width: `${(m.w / size.w) * 100}%`,
          height: `${(m.h / size.h) * 100}%`,
        }
      : undefined;

  return (
    <Dialog open onOpenChange={(next) => !next && props.onClose()}>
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
          <Button variant="secondary" kbd="Esc" onClick={props.onClose}>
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
                  onClose={() => close(i)}
                  onRemove={() => remove(i)}
                />
              ))}
              {drag && <div className="kd-feedback-box" style={pct(drag)} />}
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
                  <p className="kd-sheet-note">Click to pin a note, or pick Box and drag around an area.</p>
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
                Saved in <span className="kd-feedback-path">{folder}</span> on this computer.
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
  onClose: () => void;
  onRemove: () => void;
};

/** A mark on the screenshot: its number, the box's edge, and its note card while open. */
function MarkView({ mark, n, style, open, onOpen, onNote, onClose, onRemove }: MarkViewProps) {
  const name = `${NAMES[mark.kind]} ${n}`;
  return (
    <div className={`kd-feedback-mark kd-feedback-${mark.kind}`} style={style}>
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
                onClose();
              }
            }}
          />
          <span className="kd-feedback-hint">↵ keeps it · Esc drops an empty note</span>
        </div>
      )}
    </div>
  );
}

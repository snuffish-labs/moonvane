import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useEffect, useRef, useState } from "react";
import type { FeedbackReport, FeedbackSent, Mark } from "../../feedback.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { modKey, typing } from "../keys.js";
import { anchorOf } from "./draw.js";
import "./feedback.css";
import { Ink, type Tool, useMarking } from "./marking.js";

const TOOLS: readonly { tool: Tool; label: string; key: string }[] = [
  { tool: "pin", label: "Pin", key: "C" },
  { tool: "box", label: "Box", key: "B" },
  { tool: "pen", label: "Pen", key: "P" },
  { tool: "arrow", label: "Arrow", key: "A" },
];
const NAMES = { pin: "Pin", box: "Box", pen: "Pen", arrow: "Arrow" } as const;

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
  // The screenshot's own size, once it has loaded: marks are kept in its pixels and drawn in percent of it.
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  // A mark's note can say it all, so "What happened?" is needed only when no mark has one.
  const canSend = (summary.trim() !== "" || marks.some((m) => m.note.trim() !== "")) && !sending;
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

  const put = (mark: Mark) => {
    setMarks((m) => [...m, mark]);
    setOpen(marks.length);
  };
  const { drag, handlers } = useMarking(tool, image, put);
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
            <div className="kd-feedback-shot" {...handlers}>
              <img
                ref={image}
                src={shot}
                alt="The window when you asked to send feedback"
                draggable={false}
                onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              />
              {size && (
                <Ink
                  size={size}
                  // The screenshot is the whole window, so its CSS pixels are the window's.
                  k={size.w / window.innerWidth}
                  marks={drag?.kind === "box" ? marks : drag ? [...marks, drag] : marks}
                />
              )}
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
                  placeholder="Optional when a mark's note says it"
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

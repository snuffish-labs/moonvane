import { PREVIEW_SANDBOX, previewDoc } from "@moonvane/core/protocol";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { isKey, useKeys } from "../../renderer/bound-keys.js";
import { layerOpen } from "../sheet-open.js";
import { Button } from "./Button.js";
import { type Band, BandHead } from "./Card.js";
import { Kbd } from "./Kbd.js";
import { StatusRing } from "./StatusRing.js";

interface Option {
  /** A recommended option says so in its label. */
  label: string;
  description?: string;
  /** HTML Claude drew for this option, shown in a sandboxed frame without scripts or network. */
  preview?: string;
}

interface QuestionCardProps {
  session: string;
  question: string;
  options: Option[];
  multiSelect?: boolean;
  /** An AskUserQuestion takes the user's own words too: an Other field after the options, which wins when filled. */
  other?: boolean;
  /** Set once answered: the card collapses to this line. */
  answered?: string;
  /** The chosen labels, or the Other text alone. */
  onAnswer: (labels: string[]) => void;
  /** Needs you moves on to the next card; without it there is no Skip. */
  onSkip?: () => void;
  /** Needs you opens the card's session (↵); without it there is no Open. */
  onOpen?: () => void;
  /**
   * Needs you's keys, from anywhere in the window: 1–9 pick an option (each shows its number), a key of the key map the
   * recommended one, ⌘↵ answers. Off in the chat, where the message box takes the keys.
   */
  keys?: boolean;
  band?: Band | undefined;
  /** The chat's: how many questions what you write in the message box closes; without it there is no word of that. */
  closes?: number | undefined;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
}

/** A key typed into a text field is text, not a shortcut; one pressed on an option still is. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target instanceof HTMLInputElement
    ? !/^(radio|checkbox)$/.test(target.type)
    : target.isContentEditable || /^(TEXTAREA|SELECT)$/.test(target.tagName));

/** What a key does to the card in Needs you: pick an option (alone for the recommended one), answer, or nothing. */
function keyAction(
  e: globalThis.KeyboardEvent,
  options: Option[],
  answer: string[],
  mac: boolean | undefined,
): { label: string; alone: boolean } | "answer" | null {
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === "Enter" && mod) return answer.length > 0 ? "answer" : null;
  if (isKey(e, "question.recommended", mac)) {
    const best = recommended(options);
    return best ? { label: best.label, alone: true } : null;
  }
  if (mod || e.altKey) return null;
  const digit = /^[1-9]$/.test(e.key) ? options[Number(e.key) - 1] : undefined;
  return digit ? { label: digit.label, alone: false } : null;
}

/** The picks after `label` is picked: alone, or toggled among the others. */
function picked(now: string[], label: string, alone: boolean): string[] {
  if (alone) return [label];
  return now.includes(label) ? now.filter((l) => l !== label) : [...now, label];
}

/** The option Claude recommends: the one whose label says so. */
export const recommended = (options: Option[]) => options.find((o) => /\(recommended\)/i.test(o.label));

const whoAsks = ({ who = "Claude" }: Band) => `${who} has a question`;

/** Says that what the user writes in the message box closes the questions, all `closes` of them. */
function Instead({ closes }: { closes: number | undefined }) {
  if (closes === undefined) return null;
  return (
    <p className="kd-question-instead">
      Or write what you want instead. That closes {closes > 1 ? `all ${closes} questions` : "the question"}.
    </p>
  );
}

/** An AskUserQuestion or approval. Nothing is preselected, so Answer waits for a choice. */
export function QuestionCard({
  session,
  question,
  options,
  multiSelect,
  other,
  answered,
  onAnswer,
  onSkip,
  onOpen,
  keys = false,
  band,
  closes,
  mac,
}: QuestionCardProps) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const name = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  const chips = useKeys(mac);
  // The window's keys read the latest picks without listening again on each one.
  const latest = useRef({ options, multiSelect, onAnswer, answer: [] as string[] });

  useEffect(() => {
    if (!keys || answered !== undefined) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      // A text field takes digits as text, a sheet over the card has keys of its own, and inside the card the card's own
      // ⌘↵ answers.
      if (e.repeat || e.defaultPrevented || typing(e.target) || layerOpen()) return;
      const { options: opts, multiSelect: many, onAnswer: send, answer: now } = latest.current;
      const act = keyAction(e, opts, now, mac);
      const inside = e.target instanceof Node && box.current?.contains(e.target);
      if (!act || (act === "answer" && inside)) return;
      e.preventDefault();
      if (act === "answer") send(now);
      else setChosen((was) => picked(was, act.label, act.alone || !many));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [keys, answered, mac]);

  if (answered !== undefined) {
    return (
      <p className="kd-question-answered">
        <span aria-hidden="true">✓</span> {answered}
      </p>
    );
  }

  const toggle = (label: string) => setChosen((now) => picked(now, label, !multiSelect));
  const answer = own.trim() ? [own.trim()] : chosen;
  latest.current = { options, multiSelect, onAnswer, answer };
  const submit = () => {
    if (answer.length > 0) onAnswer(answer);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
  };

  const ownWords = other && (
    <input
      className="kd-option-other"
      aria-label="Other answer"
      placeholder={band ? "Other…" : "Or type your own answer"}
      value={own}
      onChange={(e) => setOwn(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.metaKey) submit();
      }}
    />
  );

  return (
    <fieldset
      ref={box}
      className="kd-card kd-question"
      onKeyDown={onKeyDown}
      {...(band ? { "aria-labelledby": `${name}-question` } : {})}
    >
      {band ? (
        <BandHead ring="waiting" label={whoAsks(band)} meta={session} more={band.more} />
      ) : (
        <legend className="kd-question-head">
          <StatusRing state="waiting" size={14} />
          Question · {session}
        </legend>
      )}
      <p id={`${name}-question`} className="kd-question-text">
        {question}
      </p>
      <div className="kd-question-options">
        {options.map((o, i) => (
          <label key={o.label} className="kd-option">
            <input
              type={multiSelect ? "checkbox" : "radio"}
              name={name}
              checked={chosen.includes(o.label)}
              onChange={() => toggle(o.label)}
            />
            <span className="kd-option-label">{o.label}</span>
            {o.description && <span className="kd-option-desc">{o.description}</span>}
            {o.preview && (
              <iframe
                className="kd-option-preview"
                title={`Preview: ${o.label}`}
                sandbox={PREVIEW_SANDBOX}
                srcDoc={previewDoc(o.preview)}
                tabIndex={-1}
              />
            )}
            {keys && i < 9 && <Kbd keys={String(i + 1)} />}
          </label>
        ))}
        {band && ownWords}
      </div>
      {/* One row, as board C-queue has it: the user's own words, then the ways on. */}
      <footer className="kd-question-foot">
        {!band && ownWords}
        <Instead closes={closes} />
        {onOpen && (
          <Button variant="quiet" kbd="↵" onClick={onOpen}>
            Open
          </Button>
        )}
        {onSkip && (
          <Button variant="secondary" {...(keys ? { kbd: chips("queue.skip") } : {})} onClick={onSkip}>
            Skip
          </Button>
        )}
        <Button
          variant="primary"
          kbd={
            (mac ?? (typeof navigator !== "undefined" && (navigator.userAgent?.includes("Macintosh") ?? false)))
              ? "⌘↵"
              : "Ctrl↵"
          }
          disabled={answer.length === 0}
          onClick={submit}
        >
          Answer
        </Button>
      </footer>
    </fieldset>
  );
}

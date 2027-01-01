import { PREVIEW_SANDBOX, previewDoc } from "@moonvane/core/protocol";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { isKey, useKeys } from "../../renderer/bound-keys.js";
import { canMixQuestion, formatMixAnswer } from "../../shared/mix-answer.js";
import { layerOpen } from "../sheet-open.js";
import { Button } from "./Button.js";
import { type Band, BandHead } from "./Card.js";
import { CardActions } from "./CardActions.js";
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
  /**
   * Needs you's keys, from anywhere in the window: 1–9 pick an option (each shows its number), a key of the key map the
   * recommended one or Mix answers, ⌘↵ answers. Off in the chat, where the message box takes the keys.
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

/** What a key does to the card in Needs you: pick an option (alone for the recommended one), toggle mix, answer, or nothing. */
function keyAction(
  e: globalThis.KeyboardEvent,
  options: Option[],
  answer: string[],
  canMix: boolean,
  mac: boolean | undefined,
): { label: string; alone: boolean } | "answer" | "mix" | null {
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === "Enter" && mod) return answer.length > 0 ? "answer" : null;
  if (canMix && isKey(e, "question.mix", mac)) return "mix";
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

/** The answer to send for the current picks, or empty when nothing valid is picked yet. */
function answerOf(mixing: boolean, chosen: string[], own: string): string[] {
  if (mixing) return chosen.length >= 2 ? [formatMixAnswer(chosen, own)] : [];
  return own.trim() ? [own.trim()] : chosen;
}

/** The primary button's label for normal vs mix mode. */
function submitLabel(mixing: boolean, count: number): string {
  if (!mixing) return "Answer";
  return count >= 2 ? `Ask for a mix (${count})` : "Ask for a mix";
}

type Latest = {
  options: Option[];
  many: boolean;
  canMix: boolean;
  onAnswer: (labels: string[]) => void;
  answer: string[];
  toggleMix: () => void;
  setChosen: (update: (was: string[]) => string[]) => void;
};

function handleWindowKey(
  e: globalThis.KeyboardEvent,
  box: HTMLFieldSetElement | null,
  current: Latest,
  mac: boolean | undefined,
) {
  if (e.repeat || e.defaultPrevented || typing(e.target) || layerOpen()) return;
  const act = keyAction(e, current.options, current.answer, current.canMix, mac);
  const inside = e.target instanceof Node && box?.contains(e.target);
  if (!act || (act === "answer" && inside)) return;
  e.preventDefault();
  if (act === "answer") current.onAnswer(current.answer);
  else if (act === "mix") current.toggleMix();
  else current.setChosen((was) => picked(was, act.label, act.alone || !current.many));
}

function QuestionHead(props: { band: Band | undefined; session: string; mixButton: ReactNode }) {
  const { band, session, mixButton } = props;
  if (band) {
    return (
      <BandHead
        ring="waiting"
        label={whoAsks(band)}
        meta={session}
        more={band.more}
        help={band.help}
        action={mixButton}
      />
    );
  }
  return (
    <>
      <legend className="kd-question-head">
        <StatusRing state="waiting" size={14} />
        Question · {session}
      </legend>
      {mixButton}
    </>
  );
}

function OptionRow(props: {
  option: Option;
  index: number;
  name: string;
  many: boolean;
  checked: boolean;
  keys: boolean;
  onToggle: () => void;
}) {
  const { option: o, index, name, many, checked, keys, onToggle } = props;
  return (
    <label className="kd-option">
      <input type={many ? "checkbox" : "radio"} name={name} checked={checked} onChange={onToggle} />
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
      {keys && index < 9 && <Kbd keys={String(index + 1)} />}
    </label>
  );
}

function MixToggle(props: { canMix: boolean; mixing: boolean; keys: boolean; kbd: string; onToggle: () => void }) {
  if (!props.canMix) return null;
  return (
    <Button
      variant="quiet"
      className="kd-question-mix"
      aria-pressed={props.mixing}
      {...(props.keys ? { kbd: props.kbd } : {})}
      onClick={props.onToggle}
    >
      {props.mixing ? "Mixing answers" : "Mix answers"}
    </Button>
  );
}

function OwnInput(props: {
  other: boolean | undefined;
  mixing: boolean;
  band: boolean;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  if (!props.other) return null;
  const placeholder = props.mixing
    ? "What to take from each (optional)…"
    : props.band
      ? "Other…"
      : "Or type your own answer";
  return (
    <input
      className="kd-option-other"
      aria-label={props.mixing ? "What to take from each" : "Other answer"}
      placeholder={placeholder}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.metaKey) props.onSubmit();
      }}
    />
  );
}

const isMacDefault = () => typeof navigator !== "undefined" && (navigator.userAgent?.includes("Macintosh") ?? false);

/** An AskUserQuestion or approval. Nothing is preselected, so Answer waits for a choice. */
export function QuestionCard({
  session,
  question,
  options,
  multiSelect,
  other,
  answered,
  onAnswer,
  keys = false,
  band,
  closes,
  mac,
}: QuestionCardProps) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [mixing, setMixing] = useState(false);
  const name = useId();
  const box = useRef<HTMLFieldSetElement>(null);
  const isMacOs = mac ?? isMacDefault();
  const chips = useKeys(isMacOs);
  const canMix = canMixQuestion(multiSelect, options.length);
  const many = Boolean(multiSelect || mixing);

  const toggleMix = () => {
    setMixing((was) => {
      if (was) setChosen((picks) => picks.slice(0, 1));
      return !was;
    });
  };

  // The window's keys read the latest picks without listening again on each one.
  const latest = useRef<Latest>({ options, many, canMix, onAnswer, answer: [], toggleMix, setChosen });

  useEffect(() => {
    if (!keys || answered !== undefined) return;
    const onKey = (e: globalThis.KeyboardEvent) => handleWindowKey(e, box.current, latest.current, mac);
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

  const toggle = (label: string) => setChosen((now) => picked(now, label, !many));
  const answer = answerOf(mixing, chosen, own);
  latest.current = { options, many, canMix, onAnswer, answer, toggleMix, setChosen };
  const submit = () => {
    if (answer.length > 0) onAnswer(answer);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
  };

  const mixButton = (
    <MixToggle canMix={canMix} mixing={mixing} keys={keys} kbd={chips("question.mix")} onToggle={toggleMix} />
  );
  const ownWords = (
    <OwnInput other={other} mixing={mixing} band={Boolean(band)} value={own} onChange={setOwn} onSubmit={submit} />
  );

  return (
    <fieldset
      ref={box}
      className="kd-card kd-question"
      onKeyDown={onKeyDown}
      {...(band ? { "aria-labelledby": `${name}-question` } : {})}
    >
      <QuestionHead band={band} session={session} mixButton={mixButton} />
      <p id={`${name}-question`} className="kd-question-text">
        {question}
      </p>
      <div className="kd-question-options">
        {options.map((o, i) => (
          <OptionRow
            key={o.label}
            option={o}
            index={i}
            name={name}
            many={many}
            checked={chosen.includes(o.label)}
            keys={keys}
            onToggle={() => toggle(o.label)}
          />
        ))}
        {band && ownWords}
      </div>
      <CardActions
        className="kd-question-foot"
        words={
          <>
            {!band && ownWords}
            <Instead closes={closes} />
          </>
        }
      >
        <Button variant="primary" kbd={isMacOs ? "⌘↵" : "Ctrl↵"} disabled={answer.length === 0} onClick={submit}>
          {submitLabel(mixing, chosen.length)}
        </Button>
      </CardActions>
    </fieldset>
  );
}

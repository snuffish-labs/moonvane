import type { ApprovalChange, Question } from "@moonvane/core/protocol";
import { type ReactNode, useState } from "react";
import { canMixQuestion, formatMixAnswer } from "../../shared/mix-answer.js";
import type { PhoneAnswer, PhoneCard, PhoneShown } from "../../shared/phone.js";
import { Button } from "../../ui/components/Button.js";
import { Change } from "../../ui/components/Change.js";
import { clockTime } from "../clock.js";
import { type Heard, Lost, Problem, Said, Top, useNow } from "./Parts.js";
import { send } from "./send.js";
import { lasted } from "./times.js";

type Props = {
  shown: PhoneShown;
  onBack: () => void;
  onSession: (id: string) => void;
  onSaid: (text: string) => void;
} & Heard;

function cardNote(card: PhoneCard | null, now: number): string | null {
  if (!card) return null;
  if (card.ask.kind === "notice") {
    return [
      card.name,
      ...(card.ask.meta ? [card.ask.meta] : []),
      ...(card.at === null ? [] : [`since ${clockTime(card.at, now)}`]),
    ].join(" · ");
  }
  return [
    ...(card.folder ? [card.folder] : []),
    ...(card.at === null ? [] : [`waiting ${lasted(now - card.at)}`]),
  ].join(" · ");
}

/** One card (boards PH-card, PH-question and SV-phone-card): what it asks, what Claude just said, and its answers at the bottom. */
export function CardPage({ shown, onBack, onSession, onSaid, ...heard }: Props) {
  const { card, session } = shown;
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(heard, 30_000);
  const finish = (why: string | null, said: string) => {
    setBusy(false);
    if (why === null) {
      onSaid(said);
      onBack();
    } else setProblem(why);
  };
  const answer = async (given: PhoneAnswer) => {
    if (!card || !session) return;
    setBusy(true);
    finish(await send("/api/answer", { session: session.id, card: card.id, answer: given }), `Answered ${card.name}.`);
  };
  const dismiss = async () => {
    if (!card) return;
    setBusy(true);
    finish(await send("/api/dismiss", { card: card.id }), `Put ${card.title} away.`);
  };
  const note = cardNote(card, now);
  const frame = (title: string, body: ReactNode, foot?: ReactNode) => (
    <>
      <div className="kp-body">
        <Top
          ring={card ? "waiting" : "idle"}
          name={<span className="kp-cut">{card?.name ?? session?.name ?? heard.computer}</span>}
          onBack={onBack}
        />
        {heard.lost && <Lost {...heard} />}
        <h1>{title}</h1>
        {note !== null && <p className="kp-note">{note}</p>}
        {body}
        {problem && <Problem>{problem}</Problem>}
        {session && (
          <button type="button" className="kp-link kp-last" onClick={() => onSession(session.id)}>
            Open the session ›
          </button>
        )}
      </div>
      {foot && <footer className="kp-foot">{foot}</footer>}
    </>
  );
  if (!card)
    return frame("No longer waiting", <p>It was answered on your computer, or its session went on without it.</p>);
  const parts = { card, busy, answer, frame };
  if (card.ask.kind === "notice")
    return frame(
      card.title,
      card.ask.lines.map((line) => <p key={line}>{line}</p>),
      <Button variant="secondary" disabled={busy} onClick={() => void dismiss()}>
        Put it away
      </Button>,
    );
  if (card.ask.kind === "approval") {
    const said = session?.latest?.words.findLast((w) => w.from === "claude")?.text;
    return (
      <Approval
        {...parts}
        detail={card.ask.detail}
        description={card.ask.description}
        change={card.ask.change}
        said={said}
      />
    );
  }
  if (card.ask.kind === "question") return <Questions {...parts} questions={card.ask.questions} />;
  if (card.ask.kind === "pick")
    return <Pick {...parts} choices={card.ask.choices} recommended={card.ask.recommended ?? null} />;
  return frame(card.title, <p>This one is answered in MoonVane on your computer.</p>);
}

type Parts = {
  card: PhoneCard;
  busy: boolean;
  answer: (given: PhoneAnswer) => Promise<void>;
  frame: (title: string, body: ReactNode, foot?: ReactNode) => ReactNode;
};

/** Deny… asks for a reason first, as in the window. */
function Approval({
  card,
  detail,
  description,
  change,
  said,
  busy,
  answer,
  frame,
}: Parts & {
  detail: string;
  description: string | undefined;
  change: ApprovalChange | undefined;
  said: string | undefined;
}) {
  const [all, setAll] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const body = (
    <>
      {change ? (
        <Change change={change} all={all} onAll={() => setAll(true)} />
      ) : (
        <>
          {description && <p className="kp-why">{description}</p>}
          <pre className="kp-cmd">{detail}</pre>
        </>
      )}
      {said !== undefined && (
        <>
          <p className="kp-note">Claude just said</p>
          <Said text={said} />
        </>
      )}
    </>
  );
  if (note === null)
    return frame(
      card.title,
      body,
      <>
        <Button variant="secondary" disabled={busy} onClick={() => setNote("")}>
          Deny…
        </Button>
        <Button variant="primary" disabled={busy} onClick={() => void answer({ decision: "allow" })}>
          Allow
        </Button>
      </>,
    );
  return frame(
    card.title,
    <>
      {body}
      <textarea
        className="kp-field"
        rows={1}
        aria-label="Why, or what to do instead"
        placeholder="Why, or what to do instead (optional)"
        // biome-ignore lint/a11y/noAutofocus: you just pressed Deny… to write this note.
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
    </>,
    <>
      <Button variant="secondary" disabled={busy} onClick={() => setNote(null)}>
        Back
      </Button>
      <Button variant="primary" disabled={busy} onClick={() => void answer({ decision: "deny", note: note.trim() })}>
        Deny
      </Button>
    </>,
  );
}

/** One choice of several, or with `many` one of those you can have together. */
function Option(props: {
  title: string;
  line?: string | undefined;
  recommended?: boolean;
  on: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className="kp-opt" aria-pressed={props.on} onClick={props.onPick}>
      <span className="kp-opt-head">
        <span className="kp-name">{props.title}</span>
        {props.recommended && <span className="kp-rec">Recommended</span>}
      </span>
      {props.line && <span className="kp-line">{props.line}</span>}
    </button>
  );
}

function questionButtonLabel(mixing: boolean, last: boolean, picks: number): string {
  if (!last) return "Next";
  if (!mixing) return "Answer";
  return picks >= 2 ? `Ask for a mix (${picks})` : "Ask for a mix";
}

function questionAnswerText(mixing: boolean, picks: string[], own: string): string {
  if (mixing) return picks.length >= 2 ? formatMixAnswer(picks, own) : "";
  return own.trim() || picks.join(", ");
}

/** A card's questions one at a time, sent together after the last. Words of your own stand instead of the picks. */
function Questions({ card, questions, busy, answer, frame }: Parts & { questions: Question[] }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [mixing, setMixing] = useState(false);
  const q = questions[step];
  if (!q) return frame(card.title, null);
  const canMix = canMixQuestion(q.multiSelect, q.options.length);
  const words = questionAnswerText(mixing, picks, own);
  const last = step + 1 === questions.length;
  const next = () => {
    const all = { ...answers, [q.question]: words };
    if (last) return void answer({ answers: all });
    setAnswers(all);
    setStep(step + 1);
    setPicks([]);
    setOwn("");
    setMixing(false);
  };
  const pick = (label: string) => {
    if (!q.multiSelect && !mixing) return setPicks([label]);
    setPicks((now) => (now.includes(label) ? now.filter((l) => l !== label) : [...now, label]));
  };
  const toggleMix = () => {
    setMixing((was) => {
      if (was) setPicks((now) => now.slice(0, 1));
      return !was;
    });
  };
  return frame(
    q.question,
    <>
      {questions.length > 1 && (
        <p className="kp-note">
          Question {step + 1} of {questions.length}
        </p>
      )}
      {canMix && (
        <Button variant="quiet" className="kp-mix" aria-pressed={mixing} onClick={toggleMix}>
          {mixing ? "Mixing answers" : "Mix answers"}
        </Button>
      )}
      {q.options.map((o) => (
        <Option
          key={o.label}
          title={o.label}
          line={o.description}
          on={(mixing || !own.trim()) && picks.includes(o.label)}
          onPick={() => {
            if (!mixing) setOwn("");
            pick(o.label);
          }}
        />
      ))}
      <textarea
        className="kp-field"
        rows={1}
        aria-label={mixing ? "What to take from each" : "Your own answer"}
        placeholder={mixing ? "What to take from each (optional)" : "Or type your own answer"}
        value={own}
        onChange={(e) => setOwn(e.target.value)}
      />
    </>,
    <Button variant="primary" disabled={busy || words === ""} onClick={next}>
      {questionButtonLabel(mixing, last, picks.length)}
    </Button>,
  );
}

function Pick({
  card,
  choices,
  recommended,
  busy,
  answer,
  frame,
}: Parts & { choices: { id: string; title: string }[]; recommended: string | null }) {
  const [pick, setPick] = useState<string | null>(null);
  return frame(
    card.title,
    choices.map((c) => (
      <Option
        key={c.id}
        title={c.title}
        recommended={recommended === c.id}
        on={pick === c.id}
        onPick={() => setPick(c.id)}
      />
    )),
    <Button variant="primary" disabled={busy || pick === null} onClick={() => pick !== null && void answer({ pick })}>
      Answer
    </Button>,
  );
}

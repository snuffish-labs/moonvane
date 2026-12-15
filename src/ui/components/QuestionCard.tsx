import { type KeyboardEvent, useId, useState } from "react";
import { Button } from "./Button.js";
import { StatusRing } from "./StatusRing.js";

interface Option {
  /** A recommended option says so in its label. */
  label: string;
  description?: string;
}

interface QuestionCardProps {
  session: string;
  question: string;
  options: Option[];
  multiSelect?: boolean;
  /** Set once answered: the card collapses to this line. */
  answered?: string;
  onAnswer: (labels: string[]) => void;
  onSkip: () => void;
}

/** An AskUserQuestion or approval. Nothing is preselected, so Answer waits for a choice. */
export function QuestionCard({
  session,
  question,
  options,
  multiSelect,
  answered,
  onAnswer,
  onSkip,
}: QuestionCardProps) {
  const [chosen, setChosen] = useState<string[]>([]);
  const name = useId();

  if (answered !== undefined) {
    return (
      <p className="kd-question-answered">
        <span aria-hidden="true">✓</span> {answered}
      </p>
    );
  }

  const toggle = (label: string) =>
    setChosen((now) =>
      multiSelect ? (now.includes(label) ? now.filter((l) => l !== label) : [...now, label]) : [label],
    );
  const submit = () => {
    if (chosen.length > 0) onAnswer(chosen);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && e.metaKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <fieldset className="kd-card kd-question" onKeyDown={onKeyDown}>
      <legend className="kd-question-head">
        <StatusRing state="waiting" size={14} />
        Question · {session}
      </legend>
      <p className="kd-question-text">{question}</p>
      <div className="kd-question-options">
        {options.map((o) => (
          <label key={o.label} className="kd-option">
            <input
              type={multiSelect ? "checkbox" : "radio"}
              name={name}
              checked={chosen.includes(o.label)}
              onChange={() => toggle(o.label)}
            />
            <span className="kd-option-label">{o.label}</span>
            {o.description && <span className="kd-option-desc">{o.description}</span>}
          </label>
        ))}
      </div>
      <footer className="kd-question-foot">
        <Button variant="secondary" onClick={onSkip}>
          Skip
        </Button>
        <Button variant="primary" kbd="⌘↵" disabled={chosen.length === 0} onClick={submit}>
          Answer
        </Button>
      </footer>
    </fieldset>
  );
}

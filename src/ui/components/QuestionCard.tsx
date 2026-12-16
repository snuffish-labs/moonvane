import { PREVIEW_SANDBOX, previewDoc } from "@kladler/core/protocol";
import { type KeyboardEvent, useId, useState } from "react";
import { Button } from "./Button.js";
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
}: QuestionCardProps) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [own, setOwn] = useState("");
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
  const answer = own.trim() ? [own.trim()] : chosen;
  const submit = () => {
    if (answer.length > 0) onAnswer(answer);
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
            {o.preview && (
              <iframe
                className="kd-option-preview"
                title={`Preview: ${o.label}`}
                sandbox={PREVIEW_SANDBOX}
                srcDoc={previewDoc(o.preview)}
                tabIndex={-1}
              />
            )}
          </label>
        ))}
        {other && (
          <input
            className="kd-option-other"
            aria-label="Other answer"
            placeholder="Or type your own answer"
            value={own}
            onChange={(e) => setOwn(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.metaKey) submit();
            }}
          />
        )}
      </div>
      <footer className="kd-question-foot">
        {onSkip && (
          <Button variant="secondary" onClick={onSkip}>
            Skip
          </Button>
        )}
        <Button variant="primary" kbd="⌘↵" disabled={answer.length === 0} onClick={submit}>
          Answer
        </Button>
      </footer>
    </fieldset>
  );
}

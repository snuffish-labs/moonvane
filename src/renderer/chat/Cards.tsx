import type { ApprovalAnswer, ApprovalCard, QuestionAnswer, QuestionCard, TrustCard } from "@kladler/core/protocol";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Card } from "../../ui/components/Card.js";
import { QuestionCard as QuestionView } from "../../ui/components/QuestionCard.js";

/** An AskUserQuestion: its questions one at a time, sent together after the last. */
export function Question({ card, onAnswer }: { card: QuestionCard; onAnswer: (answer: QuestionAnswer) => void }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0);
  const q = card.questions[step];
  if (!q) return null;
  const count = card.questions.length;
  const answer = (labels: string[]) => {
    const all = { ...answers, [q.question]: labels.join(", ") };
    if (step + 1 < count) {
      setAnswers(all);
      setStep(step + 1);
    } else onAnswer({ answers: all });
  };
  return (
    <QuestionView
      // A new step starts with nothing picked.
      key={step}
      session={count > 1 ? `${q.header} · ${step + 1} of ${count}` : q.header}
      question={q.question}
      options={q.options}
      multiSelect={q.multiSelect}
      other
      onAnswer={answer}
    />
  );
}

/** A tool call waiting for the user's yes: Allow, Always (saves the rule for this session) or Deny with a note. */
export function Approval({ card, onAnswer }: { card: ApprovalCard; onAnswer: (answer: ApprovalAnswer) => void }) {
  const [denying, setDenying] = useState(false);
  const [note, setNote] = useState("");
  const deny = () => onAnswer({ decision: "deny", note });
  return (
    <Card label={`Approve ${card.tool}?`} ring="waiting">
      <pre className="kd-card-detail">{card.detail}</pre>
      {card.rule && (
        <p className="kd-card-note">
          Always saves <code className="kd-card-rule">{card.rule}</code> for this session only.
        </p>
      )}
      {denying && (
        <input
          className="kd-deny-note"
          aria-label="Why, or what to do instead"
          placeholder="Tell Claude why or what to do instead (optional)"
          // biome-ignore lint/a11y/noAutofocus: the user just pressed Deny… to write this note.
          autoFocus
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && deny()}
        />
      )}
      <footer className="kd-card-actions">
        {denying ? (
          <>
            <Button variant="secondary" onClick={() => setDenying(false)}>
              Back
            </Button>
            <Button variant="primary" onClick={deny}>
              Deny
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={() => setDenying(true)}>
              Deny…
            </Button>
            {card.rule && (
              <Button variant="secondary" onClick={() => onAnswer({ decision: "always" })}>
                Always
              </Button>
            )}
            <Button variant="primary" onClick={() => onAnswer({ decision: "allow" })}>
              Allow
            </Button>
          </>
        )}
      </footer>
    </Card>
  );
}

/** A folder with project settings, before its hooks, skills and permissions load. */
export function FolderTrust({ card, onAnswer }: { card: TrustCard; onAnswer: (trusted: boolean) => void }) {
  return (
    <Card label="Load this folder's settings?" ring="waiting">
      <pre className="kd-card-detail">{card.cwd}</pre>
      <p className="kd-card-note">
        Its project hooks, skills and permissions run when Claude starts. Your user settings load either way.
      </p>
      <footer className="kd-card-actions">
        <Button variant="secondary" onClick={() => onAnswer(false)}>
          User settings only
        </Button>
        <Button variant="primary" onClick={() => onAnswer(true)}>
          Trust
        </Button>
      </footer>
    </Card>
  );
}

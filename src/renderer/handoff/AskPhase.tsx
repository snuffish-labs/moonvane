// Ask phase N (plan M4 HO3c, board I · 3 The next session starts lean, the "Asked phase 2's session" block): one
// question to a fork of the session that wrote the handoff, its answer shown here with Add to this chat and Dismiss.

import { useState } from "react";
import { Button } from "../../ui/components/Button.js";

type Step =
  | { step: "asking" }
  | { step: "waiting"; question: string }
  | { step: "answered"; question: string; answer: string }
  | { step: "failed"; question: string; error: string };

/** The question and answer as they go into the chat, so Claude reads them as what the earlier phase said. */
export function askedText(phase: number, question: string, answer: string): string {
  return `I asked phase ${phase}'s session: ${question}\n\nPhase ${phase} answered: ${answer}`;
}

export function AskPhase(props: {
  phase: number;
  ask: (question: string) => Promise<string>;
  /** Sends text into this session's chat. */
  add: (text: string) => void;
  onClose: () => void;
}) {
  const { phase, ask, add, onClose } = props;
  const [state, setState] = useState<Step>({ step: "asking" });
  const [question, setQuestion] = useState("");

  const send = (q: string) => {
    setState({ step: "waiting", question: q });
    ask(q).then(
      (answer) => setState({ step: "answered", question: q, answer }),
      (err: unknown) =>
        setState({ step: "failed", question: q, error: err instanceof Error ? err.message : String(err) }),
    );
  };

  return (
    <fieldset aria-label={`Answer from phase ${phase}`} className="kd-handoff-ask">
      <div className="kd-handoff-ask-head">
        <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-handoff-ask-icon">
          <circle cx="3.5" cy="8" r="2" fill="none" />
          <circle cx="12.5" cy="8" r="2" fill="none" />
          <path d="M5.5 8h5" />
        </svg>
        <b>{state.step === "asking" ? `Ask phase ${phase}'s session` : `Asked phase ${phase}'s session`}</b>
        <span>a fork · session {phase} stays as it was</span>
      </div>
      {state.step === "asking" ? (
        <form
          className="kd-handoff-ask-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (question.trim()) send(question.trim());
          }}
        >
          <input
            className="kd-handoff-ask-input"
            aria-label={`Question for phase ${phase}`}
            placeholder={`What should phase ${phase} tell you?`}
            // biome-ignore lint/a11y/noAutofocus: the field opens because the user pressed Ask phase N.
            autoFocus
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onClose();
            }}
          />
          <div className="kd-handoff-ask-actions">
            <Button variant="secondary" type="submit" disabled={!question.trim()}>
              Ask
            </Button>
            <Button variant="quiet" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="kd-handoff-ask-line">
            <span>You:</span> {state.question}
          </p>
          {state.step === "waiting" && (
            <p className="kd-handoff-ask-line kd-handoff-ask-wait" role="status">
              Phase {phase} is reading…
            </p>
          )}
          {state.step === "answered" && (
            <p className="kd-handoff-ask-line">
              <span>Phase {phase}:</span> {state.answer}
            </p>
          )}
          {state.step === "failed" && (
            <p className="kd-handoff-ask-line kd-sheet-error" role="alert">
              {state.error}
            </p>
          )}
          <div className="kd-handoff-ask-actions">
            {state.step === "answered" && (
              <Button
                variant="secondary"
                onClick={() => {
                  add(askedText(phase, state.question, state.answer));
                  onClose();
                }}
              >
                Add to this chat
              </Button>
            )}
            {state.step === "failed" && (
              <Button variant="secondary" onClick={() => send(state.question)}>
                Try again
              </Button>
            )}
            <Button variant="quiet" onClick={onClose}>
              Dismiss
            </Button>
          </div>
        </>
      )}
    </fieldset>
  );
}

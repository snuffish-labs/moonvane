import type { Answer, SuggestedComment } from "@moonvane/azure-devops/protocol";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark } from "../../ui/components/Spark.js";
import { isMac, modKey } from "../keys.js";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** One question and, once Claude has read, its answer or why there is none. */
type Turn = { question: string; answer: Answer | null; error: string | null };

/**
 * The conversation with Claude about one pull request and the question being written, kept by the review, so it lasts while Ask Claude's box moves
 * between the walkthrough and its sheet, or closes.
 */
export function useAskTurns() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [drafted, setDrafted] = useState<Set<number>>(() => new Set());
  const [text, setText] = useState("");
  return { turns, setTurns, drafted, setDrafted, text, setText };
}

/**
 * Ask Claude about this PR (⌘L, plan M3 PC4; board V-PR): a read-only conversation about the pull request at the
 * walkthrough's foot. Claude reads the branch and answers; a comment it suggests is offered as a draft only you see.
 */
export function AskClaude(props: {
  ask: (question: string, history: { question: string; answer: string }[]) => Promise<Answer>;
  /** Makes a suggested comment your draft on its line. */
  onDraft: (comment: SuggestedComment) => void;
  conversation: ReturnType<typeof useAskTurns>;
}) {
  const { ask, onDraft } = props;
  const { turns, setTurns, drafted, setDrafted, text, setText } = props.conversation;
  const waiting = turns.at(-1)?.answer === null && turns.at(-1)?.error === null;

  const send = () => {
    const question = text.trim();
    if (!question || waiting) return;
    const history = turns.flatMap((t) => (t.answer ? [{ question: t.question, answer: t.answer.answer }] : []));
    const at = turns.length;
    setTurns([...turns, { question, answer: null, error: null }]);
    setText("");
    const settle = (turn: Partial<Turn>) => setTurns((all) => all.map((t, i) => (i === at ? { ...t, ...turn } : t)));
    ask(question, history).then(
      (answer) => settle({ answer }),
      (err: unknown) => settle({ error: errorText(err) }),
    );
  };

  return (
    <section className="kd-ask" aria-label="Ask Claude">
      {turns.length > 0 && (
        <ol className="kd-ask-turns">
          {turns.map((t, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: turns are only ever added at the end.
            <li key={i}>
              <p className="kd-ask-question">{t.question}</p>
              {t.answer === null && t.error === null && <p className="kd-pulls-note">Claude is reading the branch.</p>}
              {t.error !== null && (
                <p className="kd-pulls-error" role="alert">
                  Claude couldn't answer: {t.error}
                </p>
              )}
              {t.answer && (
                <div className="kd-push-note">
                  <p className="kd-push-note-head">
                    <Spark size={12} />
                    <b>Claude</b>
                    <span className="kd-threads-meta">read only</span>
                  </p>
                  <p className="kd-push-note-text">{t.answer.answer}</p>
                  {t.answer.comment && (
                    <p className="kd-push-note-text">
                      <code className="kd-post-where">
                        {t.answer.comment.path}:{t.answer.comment.line}
                      </code>{" "}
                      {t.answer.comment.text}
                    </p>
                  )}
                  {t.answer.comment && !drafted.has(i) && (
                    <span>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          if (t.answer?.comment) onDraft(t.answer.comment);
                          setDrafted(new Set(drafted).add(i));
                        }}
                      >
                        Add as draft
                      </Button>
                    </span>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      <label className="kd-ask-box">
        <input
          className="kd-ask-input"
          aria-label="Ask Claude about this PR"
          placeholder="Ask Claude about this PR…"
          value={text}
          disabled={waiting}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // The review's own keys (V, A, E, X, N) are letters typed here.
            e.stopPropagation();
            if (e.key === "Escape") (e.target as HTMLInputElement).blur();
            if (e.key === "Enter") {
              e.preventDefault();
              send();
            }
          }}
        />
        <Kbd keys={modKey(isMac(), "L")} />
      </label>
    </section>
  );
}

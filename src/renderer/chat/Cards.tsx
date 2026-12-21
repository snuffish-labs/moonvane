import type {
  Card as AnyCard,
  ApprovalAnswer,
  ApprovalCard,
  CardAnswer,
  CompactAnswer,
  QuestionAnswer,
  QuestionCard,
  TrustAnswer,
  TrustCard,
} from "@moonvane/core/protocol";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Card } from "../../ui/components/Card.js";
import { QuestionCard as QuestionView } from "../../ui/components/QuestionCard.js";
import { isMac, modKey } from "../keys.js";

/** An AskUserQuestion: its questions one at a time, sent together after the last. */
export function Question(props: {
  card: QuestionCard;
  onAnswer: (answer: QuestionAnswer) => void;
  /** Needs you's keys (1–9, ⇧R, ⌘↵ from anywhere in the window). */
  keys?: boolean;
  /** Needs you's Skip and Open, in the answer row. */
  onSkip?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  mac?: boolean;
}) {
  const { card, onAnswer, keys = false, onSkip, onOpen, mac } = props;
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
      keys={keys}
      onAnswer={answer}
      {...(onSkip ? { onSkip } : {})}
      {...(onOpen ? { onOpen } : {})}
      {...(mac !== undefined ? { mac } : {})}
    />
  );
}

/**
 * A tool call waiting for the user's yes: Allow, Always (saves the rule for this session) or Deny with a note. In the
 * chat it also offers the session's Review tab on This turn, to look at what Claude changed before answering.
 */
export function Approval(props: {
  card: ApprovalCard;
  onAnswer: (answer: ApprovalAnswer) => void;
  onReview?: (() => void) | undefined;
}) {
  const { card, onAnswer, onReview } = props;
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
            {onReview && (
              <Button variant="quiet" onClick={onReview}>
                Review this turn
              </Button>
            )}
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

/** A folder with project settings, before its hooks, skills and permissions load: what would load, then the answer. */
export function FolderTrust({
  card,
  onAnswer,
  mac = isMac(),
}: {
  card: TrustCard;
  onAnswer: (answer: TrustAnswer) => void;
  mac?: boolean;
}) {
  const { files, hooks, mcpServers, unreadable } = card.settings;
  const box = useRef<HTMLDivElement>(null);
  const [remember, setRemember] = useState(false);
  // ⌘↵ only while focus is in the card: in the message box it adds a line.
  useEffect(() => {
    const el = box.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onAnswer(remember ? { trusted: true, remember } : { trusted: true });
      }
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [onAnswer, remember]);
  return (
    <div ref={box} className="kd-card-keys">
      <Card label="Load this folder's settings?" ring="waiting">
        <pre className="kd-card-detail">{card.cwd}</pre>
        {hooks.length > 0 && (
          <TrustList title="Hooks run these commands">
            {hooks.map((h, i) => (
              // A list from one settings snapshot: the order is its identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: two hooks may run the same command.
              <li key={i}>
                <span className="kd-trust-what">{h.matcher ? `${h.event} · ${h.matcher}` : h.event}</span>
                <code className="kd-trust-code">{h.command}</code>
              </li>
            ))}
          </TrustList>
        )}
        {mcpServers.length > 0 && (
          <TrustList title="MCP servers">
            {mcpServers.map((m) => (
              <li key={`${m.name} ${m.run}`}>
                <span className="kd-trust-what">{m.name}</span>
                <code className="kd-trust-code">{m.run}</code>
              </li>
            ))}
          </TrustList>
        )}
        <TrustList title="Files">
          {files.map((f) => (
            <li key={f}>
              <code className="kd-trust-code">{f}</code>
            </li>
          ))}
        </TrustList>
        {unreadable.map((u) => (
          <p key={u} className="kd-card-note kd-trust-error">
            Couldn't read {u}. Claude Code may still load it.
          </p>
        ))}
        <p className="kd-card-note">Your user settings load either way.</p>
        <label className="kd-trust-remember">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Remember for this folder, until its settings change
        </label>
        <footer className="kd-card-actions">
          <Button variant="secondary" onClick={() => onAnswer({ trusted: false })}>
            User settings only
          </Button>
          <Button
            variant="primary"
            kbd={modKey(mac, "↵")}
            onClick={() => onAnswer(remember ? { trusted: true, remember } : { trusted: true })}
          >
            Trust and load
          </Button>
        </footer>
      </Card>
    </div>
  );
}

/**
 * A plan session's first automatic compact, held (plan HO4d): Hand off writes a handoff instead, through the handoff
 * sheet; Compact lets the next automatic compact go through. Claude goes on either way.
 */
export function CompactHold({
  onAnswer,
  onHandOff,
}: {
  onAnswer: (answer: CompactAnswer) => void;
  /** The caller's: the window answers the card and opens the sheet; the menu-bar panel opens the window on it. */
  onHandOff: () => void;
}) {
  return (
    <Card label="Hand off or compact?" ring="waiting">
      <p className="kd-card-note">
        Claude Code was about to compact this plan session on its own. A handoff to a fresh session keeps what the next
        phase needs, in words you can read; a compact summarises the conversation in place. Claude goes on meanwhile,
        and the next automatic compact runs.
      </p>
      <footer className="kd-card-actions">
        <Button variant="secondary" onClick={() => onAnswer({ compact: true })}>
          Compact
        </Button>
        <Button variant="primary" onClick={onHandOff}>
          Hand off
        </Button>
      </footer>
    </Card>
  );
}

function TrustList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="kd-trust-list" aria-label={title}>
      <h4 className="kd-trust-title">{title}</h4>
      <ul>{children}</ul>
    </section>
  );
}

/** Any open card, by its kind: in the chat and in Needs you. */
export function CardView(props: {
  card: AnyCard;
  answer: (id: string, answer: CardAnswer) => void;
  /** The chat's: opens the session's Review tab on This turn. Needs you passes none. */
  onReview?: () => void;
  /** Needs you's: a question takes 1–9, ⇧R and ⌘↵ from anywhere in the window. */
  keys?: boolean;
  /** Needs you's: a question's answer row also holds Skip and Open. */
  onSkip?: (() => void) | undefined;
  onOpen?: (() => void) | undefined;
  /** A held compact's Hand off: in the window, the answer and the handoff sheet for the card's session. */
  onHandOff: () => void;
  mac?: boolean;
}) {
  const { card, answer, mac } = props;
  if (card.kind === "compact") return <CompactHold onAnswer={(a) => answer(card.id, a)} onHandOff={props.onHandOff} />;
  if (card.kind === "approval")
    return <Approval card={card} onAnswer={(a) => answer(card.id, a)} onReview={props.onReview} />;
  if (card.kind === "trust")
    return <FolderTrust card={card} onAnswer={(a) => answer(card.id, a)} {...(mac !== undefined ? { mac } : {})} />;
  return (
    <Question
      card={card}
      keys={props.keys ?? false}
      onSkip={props.onSkip}
      onOpen={props.onOpen}
      onAnswer={(a) => answer(card.id, a)}
      {...(mac !== undefined ? { mac } : {})}
    />
  );
}

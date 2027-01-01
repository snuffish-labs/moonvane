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
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { approvalAsks, denyAsks, type Sending } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { type Band, Card } from "../../ui/components/Card.js";
import { CardActions } from "../../ui/components/CardActions.js";
import { Change, isLong } from "../../ui/components/Change.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { QuestionCard as QuestionView } from "../../ui/components/QuestionCard.js";
import { useAnswerKey, useShortcut } from "../answer-key.js";
import { useKeys } from "../bound-keys.js";
import { isMac, modKey, stopKey } from "../keys.js";
import { deniedBy, HeldCard } from "./HeldCard.js";
import { Proposal } from "./Proposal.js";

/** An AskUserQuestion, or a question of a coordinator's own: its questions one at a time, sent together after the last. */
export function Question(props: {
  card: QuestionCard;
  onAnswer: (answer: QuestionAnswer) => void;
  /** Needs you's keys, from anywhere in the window: 1–9, the recommended option's and ⌘↵. */
  keys?: boolean;
  band?: Band | undefined;
  /** The chat's: what you write in the message box closes it unanswered. */
  closes?: boolean | undefined;
  mac?: boolean;
}) {
  const { card, onAnswer, keys = false, band, closes = false, mac } = props;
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
      band={band && card.coordinator ? { ...band, who: "The coordinator" } : band}
      closes={closes ? count : undefined}
      onAnswer={answer}
      {...(mac !== undefined ? { mac } : {})}
    />
  );
}

/** Whether what Always would allow is this one call, too long to say again under it. Any wider kind is said in full. */
const isWhole = ({ rule, exact }: ApprovalCard) => exact && rule && (rule.includes("\n") || rule.length > 200);

/** What an approval asks to do: a file's change, or the command, path or input whole. */
function Asked({
  card: { change, description, detail },
  keys,
  mac,
}: {
  card: ApprovalCard;
  keys: boolean;
  mac: boolean;
}) {
  const [all, setAll] = useState(false);
  const chips = useKeys(mac);
  const showAll = useCallback(() => setAll(true), []);
  useShortcut(keys && change !== undefined && isLong(change) && !all, "briefs.edit", showAll, mac);
  if (!change) {
    return (
      <>
        {description && <p className="kd-card-why">{description}</p>}
        <pre className="kd-card-detail">{detail}</pre>
      </>
    );
  }
  return <Change change={change} all={all} onAll={showAll} {...(keys ? { kbd: chips("briefs.edit") } : {})} />;
}

/** What you allow with another app on the computer. */
function OpensApp({ app, mac }: { app: NonNullable<ApprovalCard["app"]>; mac: boolean }) {
  return (
    <p className="kd-card-note">
      Claude sees this app's windows, and clicks and types in them. Allow lasts until the session closes.{" "}
      <Kbd keys={stopKey(mac)} /> stops it from anywhere.
      {app.runsCommands && " This app can run commands, so Claude could run any command there."}
    </p>
  );
}

/** The radio of the card's own rule, beside those of the patterns, which have their keys. */
const RULE = "rule";

/** Word for word it would ask again for the next one, so there the narrowest pattern is picked from the start. */
const wideAtFirst = (card: ApprovalCard) => (card.exact ? card.wider?.[0]?.key : undefined);

/** What Always would allow, where and for how long. With patterns to pick from, `wide` is the one picked, by its key. */
function AlwaysAllows(props: { card: ApprovalCard; wide: string | undefined; onWide: (key?: string) => void }) {
  const { card, wide, onWide } = props;
  if (!card.rule) return null;
  const holds = card.untilQuit ? "until you quit MoonVane" : "until you remove it in Settings";
  const where = card.inFolder ? "folder" : "repository";
  if (!card.wider) {
    return (
      <p className="kd-card-note">
        Always allows {isWhole(card) ? "exactly this" : <code className="kd-card-rule">{card.rule}</code>} in this{" "}
        {where}, {holds}.
      </p>
    );
  }
  const options = [{ key: RULE, text: card.exact ? "Only this" : card.rule }, ...card.wider];
  return (
    <div className="kd-card-note kd-card-wide">
      Always allows
      <RadioGroup
        className="kd-segmented"
        aria-label="What Always allows"
        value={wide ?? RULE}
        onValueChange={(key) => onWide(key === RULE ? undefined : String(key))}
      >
        {options.map(({ key, text }) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={key} className={key === RULE && card.exact ? "kd-segment" : "kd-segment kd-card-pattern"}>
            <Radio value={key} className="kd-sr-only" />
            {text}
          </label>
        ))}
      </RadioGroup>
      <span>
        in this {where}, {wide !== undefined && "also those that change something, "}
        {holds}.
      </span>
    </div>
  );
}

/**
 * The chat's ⌘↵ on an approval, from anywhere in the window and from the message box under it. In the Reviews panel it is
 * the card's before it is the review's around it. Drawn only while the key is
 * on, so a card you just came to, or took back, has to stand its unread time again.
 */
function AllowKey(props: { button: RefObject<HTMLButtonElement | null>; mac: boolean; onAllow: () => void }) {
  const { button, mac, onAllow } = props;
  const allowIfSeen = () => {
    // A pane over the chat hides the card, and nothing is allowed unseen.
    if (button.current?.checkVisibility?.() ?? true) onAllow();
  };
  const inItsChat = useCallback(
    (at: EventTarget | null) => {
      const within = at instanceof Element ? at.closest(".kd-composer, .kd-reviews") : null;
      const chat = within?.closest(".kd-column, .kd-reviews");
      return chat?.contains(button.current) ?? false;
    },
    [button],
  );
  useAnswerKey(true, mac, allowIfSeen, inItsChat);
  return null;
}

/**
 * A tool call waiting for the user's yes: Allow, Always (allows that kind of call in the repository) or Deny with a note. In the
 * chat it also offers the session's Review tab on This turn, to look at what Claude changed before answering.
 */
export function Approval(props: {
  card: ApprovalCard;
  onAnswer: (answer: ApprovalAnswer) => void;
  onReview?: (() => void) | undefined;
  /** Needs you's keys, from anywhere in the window: ⌘↵ allows, and a long change opens whole. */
  keys?: boolean;
  /** The shown chat's: ⌘↵ allows, also from its message box. */
  allowKey?: boolean | undefined;
  band?: Band | undefined;
  /** The chat's: what you write in the message box denies it. */
  closes?: boolean | undefined;
  mac?: boolean;
}) {
  const { card, onAnswer, onReview, keys = false, allowKey = false, band, mac = isMac() } = props;
  const button = useRef<HTMLButtonElement>(null);
  const [denying, setDenying] = useState(false);
  const [note, setNote] = useState("");
  const [wide, setWide] = useState(wideAtFirst(card));
  const deny = () => onAnswer({ decision: "deny", note });
  const allow = () => onAnswer({ decision: "allow" });
  // Not while the note is open: there ↵ denies.
  useAnswerKey(keys && !denying, mac, allow);
  return (
    <Card label={band && denying ? denyAsks(card) : approvalAsks(card)} ring="waiting" band={band}>
      {allowKey && !denying && <AllowKey button={button} mac={mac} onAllow={allow} />}
      <Asked card={card} keys={keys} mac={mac} />
      {card.app && <OpensApp app={card.app} mac={mac} />}
      <AlwaysAllows card={card} wide={wide} onWide={setWide} />
      {props.closes && !denying && (
        <p className="kd-card-note">Or write what you want instead. That denies {deniedBy(card)}.</p>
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
      <CardActions className="kd-card-actions">
        {denying ? (
          <>
            <Button variant="secondary" onClick={() => setDenying(false)}>
              Back
            </Button>
            <Button variant="primary" {...(band ? { kbd: "↵" } : {})} onClick={deny}>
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
              <Button
                variant="secondary"
                onClick={() => onAnswer({ decision: "always", ...(wide !== undefined && { wider: wide }) })}
              >
                Always
              </Button>
            )}
            <Button
              ref={button}
              variant="primary"
              {...(keys || allowKey ? { kbd: modKey(mac, "↵") } : {})}
              onClick={allow}
            >
              Allow
            </Button>
          </>
        )}
      </CardActions>
    </Card>
  );
}

/** A folder with project settings, before its hooks, skills and permissions load: what would load, then the answer. */
export function FolderTrust({
  card,
  onAnswer,
  keys = false,
  band,
  mac = isMac(),
  inPlan = false,
}: {
  card: TrustCard;
  onAnswer: (answer: TrustAnswer) => void;
  /** Needs you's ⌘↵, which trusts from anywhere in the window. */
  keys?: boolean;
  band?: Band | undefined;
  mac?: boolean;
  /** True when the session runs a plan's phase, so trusting carries across all phases (PL7). */
  inPlan?: boolean;
}) {
  const { files, hooks, mcpServers, unreadable } = card.settings;
  // MoonVane's own clone of a pull request says less than whose it is.
  const about = band && card.repository;
  const box = useRef<HTMLDivElement>(null);
  const [remember, setRemember] = useState(false);
  const trust = () => onAnswer(remember ? { trusted: true, remember } : { trusted: true });
  useAnswerKey(keys, mac, trust);
  // In the chat, ⌘↵ only while focus is in the card: in the message box it adds a line.
  useEffect(() => {
    if (keys) return;
    const el = box.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        onAnswer(remember ? { trusted: true, remember } : { trusted: true });
      }
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [keys, onAnswer, remember]);
  const holdsFor = card.repository ?? (card.worktreeOf ? `${card.worktreeOf} and its worktrees` : "this folder");
  const remembers = !card.once && (
    <label className="kd-trust-remember">
      <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
      Remember for {holdsFor}, until its settings change
    </label>
  );
  return (
    <div ref={box} className="kd-card-keys">
      <Card label="Load this folder's settings?" ring="waiting" band={band && about ? { ...band, about } : band}>
        {!about && <pre className="kd-card-detail">{card.cwd}</pre>}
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
              // An agent's own server can have the name of another one.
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
        <p className="kd-card-note">
          {inPlan ? "Trusting here carries across all phases of this plan. " : ""}
          Your user settings load either way.
        </p>
        {!band && remembers}
        <CardActions className="kd-card-actions">
          {band && remembers}
          <Button variant="secondary" onClick={() => onAnswer({ trusted: false })}>
            User settings only
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} onClick={trust}>
            Trust and load
          </Button>
        </CardActions>
      </Card>
    </div>
  );
}

/**
 * A plan session paused in PreCompact before an automatic compact (PL12): Write handoff stops the turn and opens the
 * handoff sheet; Compact & continue lets Claude compact and go on here.
 */
export function CompactHold({
  onAnswer,
  onHandOff,
  keys = false,
  band,
  mac = isMac(),
}: {
  onAnswer: (answer: CompactAnswer) => void;
  /** The caller's: the window answers the card and opens the sheet; the menu-bar panel opens the window on it. */
  onHandOff: () => void;
  /** Needs you's ⌘↵, which hands off from anywhere in the window. */
  keys?: boolean | undefined;
  band?: Band | undefined;
  mac?: boolean | undefined;
}) {
  useAnswerKey(keys, mac, onHandOff);
  return (
    <Card label="Hand off or compact?" ring="waiting" band={band}>
      <p className="kd-card-note">
        Claude is paused before compacting this session. Hand off to a fresh session with a written brief, or let Claude
        compact and continue here.
      </p>
      <CardActions className="kd-card-actions">
        <Button variant="secondary" onClick={() => onAnswer({ compact: true })}>
          Compact &amp; continue
        </Button>
        <Button variant="primary" {...(keys ? { kbd: modKey(mac, "↵") } : {})} onClick={onHandOff}>
          Write handoff
        </Button>
      </CardActions>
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
export function CardView(props: CardViewProps) {
  // A proposal says so itself, since its briefs stay open to read.
  if (props.held === undefined || props.card.kind === "proposal") return <OpenCard {...props} />;
  return (
    <>
      {/* There also while its answer is held, so one you take back finds the card as you left it. */}
      <fieldset className="kd-card-set" disabled={props.held !== null} hidden={props.held !== null}>
        <OpenCard {...props} />
      </fieldset>
      {props.held && <HeldCard card={props.card} held={props.held} more={props.band?.more ?? 0} />}
    </>
  );
}

type CardViewProps = {
  card: AnyCard;
  answer: (id: string, answer: CardAnswer) => void;
  /** The chat's: opens the session's Review tab on This turn. Needs you passes none. */
  onReview?: () => void;
  /** Needs you's keys from anywhere in the window: ⌘↵ answers, and a question or a proposal has keys of its own. */
  keys?: boolean;
  /** The shown chat's: ⌘↵ allows an approval, also from the message box. */
  allowKey?: boolean;
  /** The chat's: how it is answered in Needs you, which holds the answer so you can undo it; null while it isn't. */
  held?: Sending | null | undefined;
  /** The chat's: what you write in the message box closes it unanswered. */
  closes?: boolean;
  /** A held compact's Hand off: in the window, the answer and the handoff sheet for the card's session. */
  onHandOff: () => void;
  /** The chat's: the card stands in the band over the message box. */
  band?: Band;
  /** True when the session runs a plan's phase (PL7). */
  inPlan?: boolean;
  mac?: boolean;
};

function OpenCard(props: CardViewProps) {
  const { card, answer, band, mac } = props;
  if (card.kind === "compact")
    return (
      <CompactHold
        keys={props.keys}
        onAnswer={(a) => answer(card.id, a)}
        onHandOff={props.onHandOff}
        band={band}
        mac={mac}
      />
    );
  if (card.kind === "approval")
    return (
      <Approval
        card={card}
        keys={props.keys ?? false}
        allowKey={props.allowKey}
        onAnswer={(a) => answer(card.id, a)}
        onReview={props.onReview}
        band={band}
        closes={props.closes}
        {...(mac !== undefined ? { mac } : {})}
      />
    );
  if (card.kind === "trust")
    return (
      <FolderTrust
        card={card}
        keys={props.keys ?? false}
        onAnswer={(a) => answer(card.id, a)}
        band={band}
        inPlan={props.inPlan ?? false}
        {...(mac !== undefined ? { mac } : {})}
      />
    );
  if (card.kind === "proposal")
    return (
      <Proposal
        card={card}
        keys={props.keys ?? false}
        held={Boolean(props.held)}
        onStart={(a) => answer(card.id, a)}
        band={band}
        mac={mac}
      />
    );
  return (
    <Question
      card={card}
      keys={props.keys ?? false}
      band={band}
      closes={props.closes}
      onAnswer={(a) => answer(card.id, a)}
      {...(mac !== undefined ? { mac } : {})}
    />
  );
}

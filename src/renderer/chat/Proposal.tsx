// The sessions a coordinator proposes: the list under its words, and the card that waits for Start (board CO-proposes).

import type { ProposalCard, ProposedImage, StartAnswer } from "@moonvane/core/protocol";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { startWords } from "../../shared/cards.js";
import { shortName } from "../../shared/session-name.js";
import { Button } from "../../ui/components/Button.js";
import { type Band, Card } from "../../ui/components/Card.js";
import { CardActions } from "../../ui/components/CardActions.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { useAnswerKey, useShortcut } from "../answer-key.js";
import { useKeys } from "../bound-keys.js";
import { bridge } from "../bridge.js";
import { clockTime } from "../clock.js";
import { MODELS, MODES } from "../home/choices.js";
import { isMac, modKey, windowKey } from "../keys.js";
import { counted, shortPath } from "../window/sessions.js";
import { useBriefs, useLeftOut, usePhases } from "./briefs.js";
import { dataUrl } from "./images.js";

/** The folders its sessions go to, each once. */
const foldersIn = ({ sessions }: ProposalCard) => [...new Set(sessions.map((s) => s.folder))];

/** The pictures the sessions of a proposal get, but those you left out, in the order they are shown. */
function usePictures(card: ProposalCard) {
  const [left, leave] = useLeftOut(card);
  const pictures = card.sessions.flatMap(({ images = [] }, at) =>
    images.flatMap((number) => {
      const image = card.images?.find((one) => one.number === number);
      return image && !left[at]?.includes(number) ? [{ at, image }] : [];
    }),
  );
  return { pictures, leave };
}

/** A picture a session gets, and × to leave it out: the key goes to the next ×, and ↵ presses the one you are on. */
function Picture(props: {
  image: ProposedImage;
  session: string;
  /** The work runs in phases, and the later ones don't get it. */
  inPhases: boolean;
  fixed: boolean;
  kbd: string | undefined;
  button: Ref<HTMLButtonElement>;
  onFocus: () => void;
  onBlur: () => void;
  onLeave: () => void;
}) {
  const { image, session, inPhases, fixed, kbd, button, onFocus, onBlur, onLeave } = props;
  return (
    <span className="kd-lines-picture">
      <img src={dataUrl(image)} alt="" />
      Gets image {image.number}
      {inPhases && " in its first phase"}
      <Button
        ref={button}
        variant="quiet"
        aria-label={`Leave out image ${image.number} for ${session}`}
        title="Leave out"
        disabled={fixed}
        {...(kbd ? { kbd } : {})}
        {...{ onFocus, onBlur }}
        onClick={onLeave}
      >
        ×
      </Button>
    </span>
  );
}

/** The proposed sessions, each with its brief as you left it, where it works and the pictures it gets. */
export function ProposedSessions(props: {
  card: ProposalCard;
  /** The key that goes to the next picture acts from anywhere in the window. */
  keys: boolean;
  /** Started from Needs you, which still holds it. */
  held: boolean;
  mac?: boolean | undefined;
}) {
  const { card, keys, held, mac = isMac() } = props;
  const [briefs] = useBriefs(card);
  const { phases } = usePhases(card);
  const { pictures, leave } = usePictures(card);
  const chips = useKeys(mac);
  const list = useRef<HTMLUListElement>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  /** The picture whose × has the focus; -1 for none. */
  const [on, setOn] = useState(-1);
  /** The picture you left out last, until the focus is on the one in its place. */
  const gone = useRef<number | null>(null);
  const next = pictures.length === 0 ? -1 : (on + 1) % pictures.length;
  const fixed = card.starting === true || held;
  const acts = keys && !fixed;
  useShortcut(acts && next >= 0, "briefs.picture", () => buttons.current[next]?.focus(), mac);
  useLayoutEffect(() => {
    if (gone.current === null) return;
    // With the last one gone too, the focus stays in the list rather than back at the window's start.
    (buttons.current[Math.min(gone.current, pictures.length - 1)] ?? list.current)?.focus();
    gone.current = null;
  }, [pictures.length]);
  const chipOf = (n: number) => {
    if (!acts) return undefined;
    if (n === on) return "↵";
    return n === next ? chips("briefs.picture") : undefined;
  };
  const folders = foldersIn(card);
  return (
    <ul ref={list} className="kd-lines" aria-label="Proposed sessions" tabIndex={-1}>
      {card.sessions.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the card's order is fixed, and two may ask for one branch.
        <li key={i}>
          <StatusRing state="idle" size={14} />
          <div>
            <p className="kd-lines-text">
              <strong>{s.name}</strong> {briefs[i]}
            </p>
            {s.phases && (
              <p className="kd-lines-meta kd-lines-phases">
                {counted(phases[i]?.length ?? 0, "phase")}: {phases[i]?.map((p, n) => `${n + 1} ${p.name}`).join(" · ")}
              </p>
            )}
            <p className="kd-lines-meta">
              owns {s.owns} · branch {s.branch}
              {folders.length > 1 && ` · in ${shortPath(s.folder)}`}
            </p>
            {pictures.some(({ at }) => at === i) && (
              <div className="kd-lines-pictures">
                {pictures.map(
                  ({ at, image }, n) =>
                    at === i && (
                      <Picture
                        key={image.number}
                        {...{ image, fixed, session: s.name, inPhases: s.phases !== undefined, kbd: chipOf(n) }}
                        button={(el) => {
                          buttons.current[n] = el;
                        }}
                        onFocus={() => setOn(n)}
                        onBlur={() => setOn(-1)}
                        onLeave={() => {
                          gone.current = n;
                          setOn(-1);
                          leave(at, image.number);
                        }}
                      />
                    ),
                )}
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Your own model in words, asked for while `ask`; null until known, and in the menu-bar panel, which can't ask. */
export function useOwnModel(ask: boolean): string | null {
  const [words, setWords] = useState<string | null>(null);
  useEffect(() => {
    if (!ask || typeof bridge()?.claudeDefaultModel !== "function") return;
    // Main logs why when Claude Code can't say; the card then says "your default model".
    bridge()
      .claudeDefaultModel()
      .then(setWords, () => setWords(null));
  }, [ask]);
  return words;
}

/** What becomes of their work, by what you said of it. */
function commitWords({ sessions }: ProposalCard): string {
  const left = sessions.filter((s) => s.uncommitted).map((s) => shortName(s.name));
  const each = sessions.length === 1 ? "It" : "Each";
  if (left.length === sessions.length) return `${each} leaves its work uncommitted, as you said.`;
  const but = left.length === 0 ? "" : `, but not ${new Intl.ListFormat("en-GB").format(left)}, as you said`;
  return `${each} commits its work on its own branch${but}. Nothing is pushed until you say so.`;
}

/** How the next phase starts, by Settings' At the end of a phase. */
const NEXT_PHASE: Record<NonNullable<ProposalCard["phaseEnd"]>, string> = {
  auto: "Each starts by itself when the one before is done.",
  ask: "When one is done, you start the next from its handoff.",
  off: "When one is done, you write a handoff and start the next from it.",
};

/** Which of them run in phases, and what comes after each; null when none does. */
function phaseWords(card: ProposalCard, phases: readonly (readonly unknown[])[]): string | null {
  const plans = card.sessions.flatMap(({ name, phases: own }, i) =>
    own ? [`${shortName(name)} runs in ${counted(phases[i]?.length ?? 0, "phase")}`] : [],
  );
  if (plans.length === 0 || !card.phaseEnd) return null;
  return `${new Intl.ListFormat("en-GB").format(plans)}, one session after another. ${NEXT_PHASE[card.phaseEnd]}`;
}

/** What the sessions get and run with, as you picked it for the coordinator last. */
function Terms({ card }: { card: ProposalCard }) {
  const own = useOwnModel(card.model === null);
  const inPhases = phaseWords(card, usePhases(card).phases);
  const mode = MODES.find((m) => m.value === card.mode)?.label ?? "Default";
  const model = card.model === null ? own : (MODELS.find((m) => m.value === card.model)?.label ?? card.model);
  const held = [
    ...(card.spentToday === undefined ? [] : [`the day ends, as $${card.spentToday} is spent today`]),
    ...(card.waitsUntil === undefined ? [] : [`the 5-hour window resets at ${clockTime(card.waitsUntil, Date.now())}`]),
  ];
  return (
    <p className="kd-card-note kd-proposal-terms">
      {card.sessions.length === 1 ? "It gets" : "Each gets"} its own worktree of{" "}
      {foldersIn(card).map((folder, i) => (
        <Fragment key={folder}>
          {i > 0 && " or "}
          <code className="kd-card-rule">{shortPath(folder)}</code>
        </Fragment>
      ))}
      , in {mode} mode on {model ?? "your default model"}, as you picked. {commitWords(card)}
      {inPhases && ` ${inPhases}`}
      {card.atATime !== undefined &&
        ` ${card.atATime === 1 ? "One session runs" : `${card.atATime} sessions run`} at a time. One without a free place waits in a queue.`}
      {held.length > 0 &&
        ` No new session starts until ${held.join(", and ")}, so ${card.sessions.length === 1 ? "it waits" : "they wait"} in a queue.`}
    </p>
  );
}

/** Each brief in a text box; `onDone` is Esc's, and `onStart` ⌘↵'s, which starts from a box too. */
function Briefs(props: {
  card: ProposalCard;
  mac: boolean;
  /** They are on their way, so they stay as they are. */
  going: boolean;
  onStart: () => void;
  onDone: () => void;
}) {
  const { card, mac, going } = props;
  const [briefs, setBrief] = useBriefs(card);
  const { texts, set: setPhase } = usePhases(card);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const starts = windowKey(e.nativeEvent, mac) === "enter";
    if (!starts && e.key !== "Escape") return;
    e.preventDefault();
    // Esc would go on to stop the turn, and the card with it.
    e.stopPropagation();
    if (starts && !e.repeat) props.onStart();
    else if (!starts) props.onDone();
  };
  return card.sessions.map((s, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: as in the list above.
    <Fragment key={i}>
      <label className="kd-brief">
        {s.name}
        <textarea
          // biome-ignore lint/a11y/noAutofocus: you just pressed Edit a brief to write in it.
          autoFocus={i === 0}
          readOnly={going}
          value={briefs[i] ?? ""}
          onChange={(e) => setBrief(i, e.target.value)}
          onKeyDown={onKeyDown}
        />
      </label>
      {s.phases && (
        <p className="kd-card-note">
          Its phases: the name of each, then a step on each line. Empty one to leave it out. At least two have to be
          left.
        </p>
      )}
      {texts[i]?.map((text, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a phase you empty keeps its place until you start.
        <label key={n} className="kd-brief kd-brief-phase">
          Phase {n + 1}
          <textarea
            // Two of the sessions can run in phases.
            aria-label={`Phase ${n + 1} of ${s.name}`}
            readOnly={going}
            value={text}
            onChange={(e) => setPhase(i, n, e.target.value)}
            onKeyDown={onKeyDown}
          />
        </label>
      ))}
    </Fragment>
  ));
}

/** Esc from anywhere in the window while `on`, before the message box takes it to stop the turn. */
function useDoneKey(on: boolean, onDone: () => void) {
  useEffect(() => {
    if (!on) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || layerOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      onDone();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [on, onDone]);
}

/** Edit a brief at the left and Start last. */
function Answers(props: {
  card: ProposalCard;
  keys: boolean;
  mac: boolean;
  editing: boolean;
  going: boolean;
  ready: boolean;
  edit: Ref<HTMLButtonElement>;
  onEdit: () => void;
  onStart: () => void;
}) {
  const { card, keys, mac, editing, going, ready, edit } = props;
  const chips = useKeys(mac);
  return (
    <CardActions className="kd-card-actions kd-proposal-actions">
      <Button
        ref={edit}
        variant="quiet"
        {...(keys ? { kbd: editing ? "Esc" : chips("briefs.edit") } : {})}
        disabled={going && !editing}
        onClick={props.onEdit}
      >
        {editing ? "Done editing" : "Edit a brief"}
      </Button>
      <Button variant="primary" {...(keys ? { kbd: modKey(mac, "↵") } : {})} disabled={!ready} onClick={props.onStart}>
        {startWords(card)}
      </Button>
    </CardActions>
  );
}

/**
 * A coordinator's proposal: Start starts what the card shows, edited briefs and all. It has no Deny: stopping the
 * coordinator's turn says no. The chat lists the sessions in the turn above its band; anywhere else the card does.
 */
export function Proposal(props: {
  card: ProposalCard;
  onStart: (answer: StartAnswer) => void;
  /** Edit a brief's key and ⌘↵, from anywhere in the window. */
  keys: boolean;
  /** Started from Needs you, which still holds it so you can undo it: what would start doesn't change here. */
  held: boolean;
  band?: Band | undefined;
  mac?: boolean | undefined;
}) {
  const { card, keys, held, band, mac = isMac() } = props;
  const [briefs] = useBriefs(card);
  const [leftOut] = useLeftOut(card);
  const { phases } = usePhases(card);
  const [editing, setEditing] = useState(false);
  const edit = useRef<HTMLButtonElement>(null);
  const going = card.starting === true || held;
  const whole = card.sessions.every((s, i) => !s.phases || (phases[i]?.length ?? 0) > 1);
  const ready = !going && whole && briefs.every((b) => b.trim() !== "");
  const start = () => {
    if (!ready) return;
    const left = leftOut.map((images) => [...images]);
    props.onStart({
      start: [...briefs],
      ...(left.some((images) => images.length > 0) && { leftOut: left }),
      ...(card.sessions.some((s) => s.phases) && { phases }),
    });
  };
  const done = () => {
    setEditing(false);
    edit.current?.focus();
  };
  useAnswerKey(keys && ready, mac, start);
  useShortcut(keys && !going && !editing, "briefs.edit", () => setEditing(true), mac);
  useDoneKey(keys && editing, done);
  return (
    <Card label={`${startWords(card)}?`} ring="waiting" band={band && { ...band, who: "The coordinator" }}>
      {card.problem && (
        <p className="kd-card-note kd-trust-error" role="alert">
          Nothing started. {card.problem}
        </p>
      )}
      {!band && !editing && <ProposedSessions {...{ card, keys, held, mac }} />}
      {editing && <Briefs card={card} mac={mac} going={going} onStart={start} onDone={done} />}
      {held ? (
        <p className="kd-card-note">You started this from Needs you, where you can still undo it.</p>
      ) : (
        <Terms card={card} />
      )}
      <Answers
        {...{ card, keys, mac, editing, going, ready, edit }}
        onEdit={editing ? done : () => setEditing(true)}
        onStart={start}
      />
    </Card>
  );
}

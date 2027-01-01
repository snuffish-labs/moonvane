// Questions on the side (plan LD13): asked about the session, answered outside its conversation. The last one stands in
// a card over the message box, and all of them in a tab beside the chat.

import { type FormEvent, type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "../../ui/components/Button.js";
import { StatusPill } from "../../ui/components/StatusPill.js";
import { ReplyMarkdown } from "../chat/Markdown.js";
import type { SurfaceCommand } from "../surface/surface-commands.js";
import { useGivesWay } from "./app-tab.js";
import type { StageView } from "./SurfaceStage.js";
import type { AsideTurn, SessionClient } from "./session-client.js";
import type { AsideSlot } from "./types.js";
import "./aside.css";

/** Claude Code's own name for it, which its commands leave out: here the window answers it. */
export const BTW = {
  name: "btw",
  description: "Ask Claude something on the side: the answer stays out of the conversation",
  argumentHint: "<question>",
};

/** What a message that starts with `/btw` asks on the side, empty when it names nothing; null for any other message. */
export function btwOf(text: string): string | null {
  const said = /^\s*\/btw(?:\s+([\s\S]*))?$/.exec(text);
  return said && (said[1] ?? "").trim();
}

/** A question on the side and its answer as they go in the message: Claude hasn't seen either in the conversation. */
export const asideText = (question: string, answer: string) =>
  `I asked you on the side: ${question}\n\nYou answered: ${answer}\n`;

/** The field for the next question: what stands in it goes along when the card moves. */
interface Field {
  text: string;
  setText: (text: string) => void;
  /** Counts how often the field was asked to take the keyboard. */
  asked: number;
  due: RefObject<boolean>;
}

function AskField(props: { field: Field; first: boolean; disabled: boolean; onAsk: (question: string) => boolean }) {
  const { field, first, disabled } = props;
  const box = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is when the focus is due.
  useEffect(() => {
    if (!field.due.current) return;
    field.due.current = false;
    box.current?.focus();
  }, [field.asked]);
  const words = field.text.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (words && !disabled && props.onAsk(words)) field.setText("");
  };
  return (
    <form className="kd-aside-ask" onSubmit={submit}>
      <input
        ref={box}
        aria-label="Question on the side"
        placeholder={first ? "What do you want to know?" : "Ask more about it"}
        value={field.text}
        onChange={(e) => field.setText(e.target.value)}
      />
      <Button variant="secondary" kbd="↵" type="submit" disabled={!words || disabled}>
        Ask
      </Button>
    </form>
  );
}

/** What Claude said to one, or how it goes. */
function Said({ turn, onAgain }: { turn: AsideTurn; onAgain: (() => void) | undefined }) {
  const { said } = turn;
  if (said === null)
    return (
      <p role="status">
        <StatusPill state="working" label="Claude is answering" />
      </p>
    );
  if ("error" in said)
    return (
      <div className="kd-aside-failed">
        <p role="alert">{said.error}</p>
        {onAgain && (
          <Button variant="secondary" onClick={onAgain}>
            Ask again
          </Button>
        )}
      </div>
    );
  return (
    <div className="kd-read">
      <ReplyMarkdown source={said.text} />
      {said.unfinished && <p className="kd-aside-note">Claude was cut short here.</p>}
    </div>
  );
}

const OUTSIDE = "Outside the conversation. Claude goes on with its work.";

interface Shown {
  turns: readonly AsideTurn[];
  field: Field;
  /** Nothing can be asked now: the session has stopped, or Claude still answers one. */
  disabled: boolean;
  onAsk: (question: string) => boolean;
  /** Asks the one that failed again. */
  onAgain: (() => void) | undefined;
  onClose: () => void;
  onMove: () => void;
}

/** Esc anywhere in `it` closes it. */
const closesOnEsc = (onClose: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape" || e.defaultPrevented || e.nativeEvent.isComposing) return;
  e.preventDefault();
  e.stopPropagation();
  onClose();
};

/** The last one, over the message box. */
function AsideCard(props: Shown & { onPut: (text: string) => void }) {
  const last = props.turns.at(-1);
  const said = last?.said && "text" in last.said ? last.said.text : null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: Esc closes it, whatever in it has the focus.
    <section
      className="kd-aside-card"
      aria-label="Question on the side"
      tabIndex={-1}
      onKeyDown={closesOnEsc(props.onClose)}
    >
      <header className="kd-aside-head">
        <h3>{last?.question ?? "Ask on the side"}</h3>
        <p className="kd-aside-note">{OUTSIDE}</p>
        <div className="kd-aside-acts">
          {last && said !== null && (
            <Button variant="quiet" onClick={() => props.onPut(asideText(last.question, said))}>
              Put in the message
            </Button>
          )}
          <Button variant="quiet" onClick={props.onMove}>
            Beside the chat
          </Button>
          <Button variant="quiet" kbd="Esc" onClick={props.onClose}>
            Close
          </Button>
        </div>
      </header>
      {last && (
        <div className="kd-aside-said">
          <Said turn={last} onAgain={props.onAgain} />
        </div>
      )}
      <AskField field={props.field} first={!last} disabled={props.disabled} onAsk={props.onAsk} />
    </section>
  );
}

/** All of them, in the tab beside the chat. `head` is where its buttons go. */
function AsidePane({ head, ...props }: Shown & { head: HTMLElement | null }) {
  const { turns } = props;
  const list = useRef<HTMLOListElement>(null);
  const last = turns.at(-1);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the newest is the one to see, when it is asked and answered.
  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [last?.id, last?.said]);
  const buttons = (
    <>
      <Button variant="quiet" onClick={props.onMove}>
        Over the message box
      </Button>
      <Button variant="secondary" kbd="Esc" onClick={props.onClose}>
        Close
      </Button>
    </>
  );
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: Esc closes it, whatever in it has the focus.
    <section
      className="kd-aside-pane"
      aria-label="Questions on the side"
      tabIndex={-1}
      onKeyDown={closesOnEsc(props.onClose)}
    >
      {head && createPortal(buttons, head)}
      <p className="kd-aside-note">{OUTSIDE}</p>
      <ol ref={list} className="kd-aside-turns">
        {turns.map((turn) => (
          <li key={turn.id}>
            <h3>{turn.question}</h3>
            <Said turn={turn} onAgain={turn === last ? props.onAgain : undefined} />
          </li>
        ))}
      </ol>
      <AskField field={props.field} first={!last} disabled={props.disabled} onAsk={props.onAsk} />
    </section>
  );
}

/** The commands for the whole stage, whatever stands on it. */
const OF_THE_STAGE: readonly SurfaceCommand["kind"][] = ["toggle-stage", "show-stage", "maximize-stage"];

/**
 * A session's questions on the side: what the chat takes of them, and their tab on the stage while they stand there.
 * `waiting` names the surfaces that wait for the user. `onPut` puts text in
 * the message to Claude, `onMessage` the keyboard there, and `onStage` shows the stage.
 */
export function useAside(its: {
  client: SessionClient;
  turns: readonly AsideTurn[];
  live: boolean;
  /** Not in a pull request's review or a coordinator. */
  offered: boolean;
  /** The stage has surfaces to show, or the running app. */
  surfaces: boolean;
  app: boolean;
  waiting: readonly string[];
  stage: RefObject<HTMLElement | null>;
  onPut: (text: string) => void;
  onMessage: () => void;
  onStage: () => void;
}) {
  const { client, turns, live, onPut, onMessage, onStage } = its;
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<"over" | "front" | "behind">("over");
  const [text, setText] = useState("");
  const [asked, setAsked] = useState(0);
  const due = useRef(false);
  const beside = open && place !== "over";
  const front = beside && (place === "front" || !(its.surfaces || its.app));
  const behind = () => setPlace((now) => (now === "front" ? "behind" : now));
  useGivesWay(front, its.waiting, its.stage, behind);

  const show = () => {
    setPlace("front");
    onStage();
  };
  const toField = () => {
    due.current = true;
    setAsked((n) => n + 1);
  };
  const last = turns.at(-1);
  const waits = last?.said === null;
  const ask = (question: string): boolean => {
    if (!live) return false;
    if (question && !client.askAside(question)) return false;
    if (!question) toField();
    setOpen(true);
    if (beside) show();
    return true;
  };
  const close = () => {
    client.closeAsides();
    setOpen(false);
    setPlace("over");
    setText("");
  };
  const closeToMessage = () => {
    close();
    onMessage();
  };
  const move = () => {
    toField();
    if (beside) setPlace("over");
    else show();
  };
  const failed = last?.said && "error" in last.said ? last.question : null;
  const shown: Shown = {
    turns,
    field: { text, setText, asked, due },
    disabled: !live || waits,
    onAsk: ask,
    onAgain: failed !== null && live ? () => void ask(failed) : undefined,
    onClose: closeToMessage,
    onMove: move,
  };
  const put = (answer: string) => {
    close();
    onPut(answer);
  };
  const over = open && place === "over";
  const slot: AsideSlot = {
    ask,
    waits,
    card: over && <AsideCard {...shown} onPut={put} />,
    close: () => {
      if (over) close();
      return over;
    },
  };
  const view: StageView | null = beside
    ? {
        id: "on the side",
        name: "On the side",
        help: "chat.aside",
        front,
        onShow: show,
        onOther: behind,
        closes: true,
        draw: (head: HTMLElement | null): ReactNode => <AsidePane {...shown} head={head} />,
      }
    : null;
  /** What a command shows on the stage goes before it. True when that was all: the next surface is the one behind it. */
  const onCommand = ({ kind }: SurfaceCommand): boolean => {
    if (!OF_THE_STAGE.includes(kind)) behind();
    return kind === "next-surface" && front && its.surfaces;
  };
  return { slot: its.offered ? slot : undefined, view, front, beside, onCommand };
}

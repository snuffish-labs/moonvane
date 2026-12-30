// Ask Claude about lines of a diff, in a box under the last of them (RX15). The questions are turns of the session's
// conversation, so the box holds no answers of its own: it shows the turns about its lines.

import { newsOf } from "@moonvane/azure-devops/protocol";
import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark } from "../../ui/components/Spark.js";
import { isBound, isKey, useKeys } from "../bound-keys.js";
import {
  FileLinkContext,
  FilePlaceContext,
  FileRefButton,
  LinkErrors,
  type OpenFileHandler,
} from "../chat/Markdown.js";
import { groupTurns, type ToolCall, type Turn, toolInput, toolResults } from "../chat/turn.js";
import { turnParts } from "../chat/turn-steps.js";
import { typing } from "../keys.js";
import type { AskBoxProps, AskKey } from "../review/ask-lines.js";
import { linesOf, type Spot } from "../review/comments.js";
import { questionOf, questionText } from "../review/question.js";
import type { SessionClient } from "../session/session-client.js";
import { AskedTurn, type AskedTurnProps, nameOf, QueuedQuestion, textOf, Waits } from "./AskedTurn.js";
import { useFollowAnswer } from "./follow-answer.js";

type AskUnderProps = AskBoxProps & {
  claude: SessionClient;
  stopped: boolean | undefined;
  /** The files the review shows, which a link can go to; null until they are read. */
  changed: ReadonlySet<string> | null;
  onGo: OpenFileHandler;
  Suggested?: AskedTurnProps["Suggested"];
  /** In the review of a session that works on the code: goes to its chat, which the questions are turns of. */
  onChat?: () => void;
};

/** The part of a turn that one question began: `cut` when another of yours came before Claude was done with it. */
type Asked = { turn: Turn; cut: boolean };

/** The questions `isHere` knows, each up to your next one: Send now puts questions about other things in the same turn. */
function askedIn(turns: readonly Turn[], isHere: (text: string) => boolean): Asked[] {
  return turns.flatMap((turn) => {
    const parts: Asked[] = [];
    for (const m of [...(turn.user ? [turn.user] : []), ...turn.rest]) {
      const last = parts.at(-1);
      // A push told of meanwhile is no question of yours: Claude's answer goes on under it.
      if (m.role === "user" && !newsOf(textOf(m))) {
        if (last) last.cut = true;
        parts.push({ turn: { user: m, rest: [], info: null }, cut: false });
      } else last?.turn.rest.push(m);
    }
    const end = parts.at(-1);
    if (end) end.turn.info = turn.info;
    return parts.filter((p) => p.turn.user && isHere(textOf(p.turn.user)));
  });
}

/** Claude's answer to a question it is done with: its last words. None while it writes, or when it was cut off. */
function answerOf(asked: Asked | undefined, live: boolean): string | null {
  if (!asked || live || asked.cut || (asked.turn.info?.end ?? "done") !== "done") return null;
  const last = turnParts(asked.turn.rest).shown.findLast((s) => s.kind === "text");
  return last?.kind === "text" ? last.text.trim() : null;
}

/** What was asked about the box's lines and said to it, and what still waits. */
function useAsked(claude: SessionClient, stopped: boolean | undefined, isAbout: AskBoxProps["isHere"]) {
  const { state, messages, queue } = useSyncExternalStore(claude.subscribe, claude.getSnapshot);
  const isHere = (said: string) => {
    const { about, code } = questionOf(said);
    return about !== null && isAbout(about, code);
  };
  const all = groupTurns(messages);
  const asked = askedIn(all, isHere);
  const turns = asked.map((a) => a.turn);
  const waiting = queue.filter((q) => isHere(q.text));
  // Claude is at the last of them: the one its newest message belongs to.
  const live = state.busy && !stopped && asked.at(-1)?.cut === false && isLast(all.at(-1), turns.at(-1));
  const during = live ? all.at(-1)?.rest : undefined;
  const waits = live || waiting.length > 0;
  return {
    state,
    turns,
    waiting,
    live,
    during,
    waits,
    answer: waiting.length > 0 ? null : answerOf(asked.at(-1), live),
  };
}

/** Closed, or folded away with its file, the box would leave its focus on the page, where the review's keys don't work. */
function useFocusBack(box: RefObject<HTMLElement | null>, refocus: () => void) {
  const leave = useRef(refocus);
  leave.current = refocus;
  useLayoutEffect(() => {
    const el = box.current;
    return () => {
      if (el?.contains(document.activeElement)) leave.current();
    };
  }, [box]);
}

/** `Lines 95–97`, or `Removed line 4`. */
const nameLines = (at: Spot) =>
  `${at.removed ? "Removed line" : "Line"}${at.end === undefined ? "" : "s"} ${linesOf(at)}`;

/** What the box says of where it is: a pull request's review, or the review of a session that works on the code. */
const WORDS = {
  // The banner over a pull request's review says when its session has stopped.
  pull: { place: "Files", note: "only you see it", reads: "branch", stopped: null, key: "pull.ask" },
  session: {
    place: "Review",
    note: "a turn in this session's chat",
    reads: "code",
    stopped: "Claude isn't running, so nothing can be asked.",
    key: "session.message",
  },
} as const satisfies Record<string, { key: AskKey } & Record<string, unknown>>;

export function AskUnder(props: AskUnderProps) {
  const { claude, stopped, at, code, onGo, text, onText, onWriting, takesFocus, asks, onDraft, onClose, onChat } =
    props;
  const { state, turns, waiting, live, during, waits, answer } = useAsked(claude, stopped, props.isHere);
  const now = code?.join("\n") ?? null;
  // Nothing can be asked while Claude isn't running.
  const writing = props.writing && !stopped;
  const [tooLong, setTooLong] = useState(false);
  const error = tooLong ? TOO_LONG : (state.error ?? state.authError);

  const box = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asks` is when the focus is due.
  useEffect(() => {
    if (takesFocus()) (input.current ?? box.current)?.focus();
  }, [asks]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only what the lines read matters.
  useEffect(() => {
    if (now !== null) props.onRead();
  }, [now]);
  useFocusBack(box, props.refocus);
  const followAnswer = useFollowAnswer(box, at, waits, `${turns.length} ${waiting.length}`);

  const send = () => {
    const question = text.trim();
    if (!question || stopped) return;
    const message = questionText(question, at, code, onChat !== undefined);
    setTooLong(message.length > MESSAGE_CHARS);
    if (message.length > MESSAGE_CHARS) return;
    followAnswer();
    claude.sendChat(message);
    onText("");
    onWriting(false);
  };
  const words = WORDS[onChat ? "session" : "pull"];
  // From an empty question its key goes on to the session's chat.
  const more = writing && text.trim() === "" && onChat ? onChat : () => onWriting(true);
  const onKeyDown = (e: KeyboardEvent) => {
    const act = keyOf(e, words.key, { send, close: onClose, more });
    if (act) e.preventDefault();
    // The review's and the window's keys still act, but for those that type in the question or send the review.
    const types = e.key === "Enter" || (!e.metaKey && !e.ctrlKey && !isBound(e.nativeEvent));
    if (act || (typing(e.target) && types)) e.stopPropagation();
    act?.();
  };

  const lines = nameLines(at);
  return (
    <FileLinkContext.Provider value={onGo}>
      <FilePlaceContext.Provider value={words.place}>
        {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: the keys of the box, whatever in it has the focus. */}
        <section
          ref={box}
          className="kd-ask-under"
          aria-label={`Ask Claude about ${lines.toLowerCase()}`}
          tabIndex={-1}
          onKeyDown={onKeyDown}
        >
          <Head lines={lines} note={words.note} rewritten={props.rewritten} />
          {turns.length > 0 && (
            <ol className="kd-ask-turns">
              {turns.map((t, i) => (
                <AskedTurn
                  key={t.user?.id ?? t.rest[0]?.id}
                  turn={t}
                  live={live && i === turns.length - 1}
                  during={i === turns.length - 1 ? during : undefined}
                  changed={props.changed}
                  Suggested={props.Suggested}
                  reads={words.reads}
                  here
                />
              ))}
            </ol>
          )}
          <FilesRead turns={turns} cwd={state.context?.cwd ?? null} changed={props.changed} />
          {waiting.map((q) => (
            <QueuedQuestion
              key={q.id}
              text={q.text}
              held={q.held}
              stopped={stopped}
              started={state.started}
              onSend={() => {
                claude.sendQueuedNow(q.id);
                box.current?.focus();
              }}
            />
          ))}
          {waits && <Waits state={state} />}
          {error && (
            <p className="kd-ask-error" role="alert">
              {error}
            </p>
          )}
          {stopped && words.stopped && <p className="kd-ask-note">{words.stopped}</p>}
          {writing && (
            <label className="kd-ask-box">
              <input
                ref={input}
                className="kd-ask-under-input"
                aria-label={`Ask about ${at.path} ${lines.toLowerCase()}`}
                placeholder={at.end === undefined ? "Ask about this line…" : "Ask about these lines…"}
                value={text}
                onChange={(e) => onText(e.target.value)}
              />
              <Kbd keys="↵" />
            </label>
          )}
          <Actions
            onDraft={answer === null ? null : () => onDraft(answer)}
            onMore={() => onWriting(true)}
            waits={waiting.length > 0}
            onStop={() => {
              claude.send({ type: "interrupt" });
              box.current?.focus();
            }}
            {...{ live, writing, stopped, onClose, askKey: words.key }}
          />
        </section>
      </FilePlaceContext.Provider>
    </FileLinkContext.Provider>
  );
}

function Head({ lines, note, rewritten }: { lines: string; note: string; rewritten: boolean }) {
  return (
    <header className="kd-ask-under-head">
      <Spark size={12} />
      <b>Ask Claude</b>
      <span className="kd-ask-under-lines">{lines}</span>
      <span className="kd-ask-note">{rewritten ? "These lines have changed since" : note}</span>
    </header>
  );
}

/** What can be done with what was said. */
function Actions(props: {
  /** Null without an answer to make a comment of. */
  onDraft: (() => void) | null;
  onMore: () => void;
  /** A question waits for its turn: board `AQ-waits` offers no other. */
  waits: boolean;
  onStop: () => void;
  onClose: () => void;
  live: boolean;
  writing: boolean;
  stopped: boolean | undefined;
  askKey: AskKey;
}) {
  const { onDraft, onMore, waits, onStop, onClose, live, writing, stopped, askKey } = props;
  const chips = useKeys();
  return (
    <span className="kd-ask-under-actions">
      {onDraft && (
        // Its key can be a letter of the question while one is written.
        <Button
          variant="secondary"
          {...(writing ? {} : { kbd: chips("pull.commentAnswer") })}
          data-ask-comment=""
          onClick={onDraft}
        >
          Turn into comment
        </Button>
      )}
      {!writing && !waits && (
        <Button variant="secondary" kbd={chips(askKey)} disabled={stopped} onClick={onMore}>
          Ask more
        </Button>
      )}
      {live && (
        <Button variant="secondary" onClick={onStop}>
          Stop
        </Button>
      )}
      <Button variant="quiet" kbd="Esc" onClick={onClose}>
        Dismiss
      </Button>
    </span>
  );
}

/** Whether `part` is the end of `turn`. */
const isLast = (turn: Turn | undefined, part: Turn | undefined) =>
  part !== undefined && (turn?.rest.at(-1) ?? turn?.user) === (part.rest.at(-1) ?? part.user);

const TOO_LONG = `The question wasn't sent: with the code it is longer than the ${MESSAGE_CHARS} characters a message may have. Ask about fewer lines.`;

type Acts = Record<"send" | "close" | "more", () => void>;

/**
 * What a key does in the box. ↵ on a button presses it, and one that ends a composed letter sends nothing. ⌘↵ sends the
 * question too, as it adds the comment in the box next to it.
 */
function keyOf(e: KeyboardEvent, askKey: AskKey, acts: Acts): (() => void) | null {
  if (isKey(e.nativeEvent, askKey)) return acts.more;
  const isSend = typing(e.target) && e.key === "Enter" && !e.nativeEvent.isComposing;
  if (isSend && !e.altKey && !e.shiftKey) return acts.send;
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return null;
  return e.key === "Escape" ? acts.close : null;
}

type Read = { path: string; line: number | null };

const slashes = (path: string) => path.replaceAll("\\", "/");

/** What a Read call read, by its path in the repository; null without a path. */
function readOf(call: ToolCall, cwd: string | null): Read | null {
  const { file_path, offset } = toolInput(call);
  if (typeof file_path !== "string") return null;
  const full = slashes(file_path);
  const root = cwd === null ? null : `${slashes(cwd)}/`;
  const path = root && full.startsWith(root) ? full.slice(root.length) : full;
  return { path, line: typeof offset === "number" && offset > 0 ? offset : null };
}

/** The places Claude read in these turns, each once. */
function readsOf(turns: readonly Turn[], cwd: string | null): Map<string, Read> {
  const messages = turns.flatMap((t) => t.rest);
  const results = toolResults(messages);
  const reads = messages
    .flatMap((m) => m.parts)
    .flatMap((p) => (p.type === "tool-call" && p.name === "Read" && results.get(p.id) === "done" ? [p] : []))
    .flatMap((call) => readOf(call, cwd) ?? []);
  return new Map(reads.map((r) => [`${r.path}:${r.line}`, r]));
}

/** What Claude read for these turns, as links to the lines in the review. */
function FilesRead(props: { turns: readonly Turn[]; cwd: string | null; changed: ReadonlySet<string> | null }) {
  const { turns, cwd, changed } = props;
  const read = readsOf(turns, cwd);
  if (read.size === 0) return null;
  return (
    <LinkErrors>
      <p className="kd-ask-read">
        <span>Read</span>
        {[...read].map(([key, { path, line }]) => {
          const name = `${nameOf(path)}${line === null ? "" : `:${line}`}`;
          // The review shows only the files that changed, so there is no way to another one from here.
          if (!changed?.has(path))
            return (
              <span key={key} title={path}>
                {name}
              </span>
            );
          return (
            <FileRefButton key={key} path={path} {...(line === null ? {} : { line: String(line) })}>
              {name}
            </FileRefButton>
          );
        })}
      </p>
    </LinkErrors>
  );
}

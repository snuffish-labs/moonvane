// Ask Claude in a review session (RS3): the session's own conversation beside the review, in the context rail while it
// shows, else in a sheet under the diffs. Each question is a turn, so Claude remembers the ones before it.

import { isFirstReadContext } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { SUGGEST_COMMENT_TOOL } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import {
  type ComponentProps,
  type ComponentType,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ShortcutId } from "../../shared/default-keys.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { Spark } from "../../ui/components/Spark.js";
import { AskedTurn, type AskedTurnProps, nameOf, QueuedQuestion, textOf, Waits } from "../ask/AskedTurn.js";
import { AskUnder } from "../ask/AskUnder.js";
import { isBound, isKey, useKeys } from "../bound-keys.js";
import {
  FileLinkContext,
  FilePlaceContext,
  FileRefButton,
  LinkErrors,
  type OpenFileHandler,
} from "../chat/Markdown.js";
import { groupTurns, type Turn, toolInput, toolOutputs, toolResults } from "../chat/turn.js";
import { SurfaceTitles, surfaceTitles } from "../chat/UserMessage.js";
import type { AskBoxProps } from "../review/ask-lines.js";
import { linesOf, type Spot } from "../review/comments.js";
import type { Place } from "../review/Diffs.js";
import { questionText } from "../review/question.js";
import { selectedLines } from "../review/range.js";
import type { SessionClient } from "../session/session-client.js";
import type { useRail } from "./ContextRail.js";
import { type AskedComment, suggestionKey } from "./handled-suggestions.js";
import type { useNarrowReview } from "./Narrow.js";

/** The question being written and the lines it is about, kept by the review while the chat moves or closes. */
export function useQuestion(left: { text: string; about: Spot | null }) {
  const [text, setText] = useState(left.text);
  const [about, setAbout] = useState(left.about);
  return { text, setText, about, setAbout };
}

/** Where Ask Claude shows: in the context rail while that shows, else in the sheet; nowhere without a session to ask. */
export function useAskPlaces(props: {
  root: RefObject<HTMLElement | null>;
  claude: SessionClient | undefined;
  rail: ReturnType<typeof useRail>;
  narrow: ReturnType<typeof useNarrowReview>;
  /** Lines are picked in the diffs as it opens: it is asked about them in a box under them. */
  onLines: (lines: Spot) => void;
  /** The lines of the one change zen mode shows, asked about when none are picked; null out of it. */
  change: () => Spot | null;
  /** Shows the files with what stands beside them, out of zen mode and Chapters. */
  showFiles: () => void;
  /** The Reviews panel is open, whose box it then is. */
  inPanel: boolean;
}) {
  const { root, claude, rail, narrow, onLines, change, showFiles, inPanel } = props;
  const chips = useKeys();
  // Without a file in view the rail shows nothing, so the conversation needs its sheet there too.
  const railShown = rail.file !== undefined;
  const open = () => {
    const lines = claude ? (selectedLines(root.current) ?? change()) : null;
    if (lines) return onLines(lines);
    if (inPanel) return root.current?.querySelector<HTMLInputElement>(".kd-reviews .kd-ask-input")?.focus();
    showFiles();
    narrow.ask(railShown);
  };
  return {
    inSheet: claude !== undefined && !inPanel && narrow.askOpen && (narrow.narrow || !railShown),
    open: claude && open,
    /** Asks about the lines picked, else about the pull request, while there is a session to ask. */
    keys: claude || inPanel ? [{ is: (e: KeyboardEvent) => isKey(e.nativeEvent, "pull.ask"), act: open }] : [],
    /** At the walkthrough's foot, while no rail shows the conversation: a way to it. */
    atFoot: claude && !railShown && !inPanel && (
      <span>
        <Button variant="secondary" kbd={chips("pull.ask")} onClick={open}>
          Ask Claude
        </Button>
      </span>
    ),
    /** In the context rail: the session's conversation, a section among the file's. */
    inRail: (box: ReactNode): ReactNode =>
      claude && (
        <div className="kd-pull-rail-ask">
          <h4 className="kd-pull-rail-head">
            <Spark size={12} />
            Ask Claude
          </h4>
          {box}
        </div>
      ),
    toggleRail: () => {
      rail.toggle();
      // The rail's divider goes with it, so the review takes the focus and its keys still work.
      if (document.activeElement?.closest(".kd-review-divider")) root.current?.focus({ preventScroll: true });
      // Its box moves between the rail and the sheet, and the focus goes with it.
      const asking = claude && !narrow.narrow && document.activeElement?.closest(".kd-ask");
      if (asking) narrow.ask(!railShown && rail.current !== undefined);
    },
  };
}

/** Goes to a line Claude cites in a file Files shows; `missing` says why it shows no other. */
export const changedOnly =
  (files: readonly { path: string }[], missing: string, go: (place: Place) => void) =>
  (path: string, line: number | null) => {
    if (!files.some((f) => f.path === path)) throw new Error(missing);
    go({ path, line });
  };

/** The comments Claude suggested in these messages, each once; a call the tool refused, or hasn't answered, is none. */
function commentsIn(messages: readonly UIMessage[]): AskedComment[] {
  const results = toolResults(messages);
  const outputs = toolOutputs(messages);
  const found = new Map<string, AskedComment>();
  for (const p of messages.flatMap((m) => m.parts)) {
    if (p.type !== "tool-call" || p.name !== SUGGEST_COMMENT_TOOL || results.get(p.id) !== "done") continue;
    const { path, line, text: said } = toolInput(p);
    if (typeof path !== "string" || typeof line !== "number" || typeof said !== "string") continue;
    const head = /, commit ([0-9a-f]{40})\./.exec(outputs.get(p.id) ?? "")?.[1] ?? null;
    const comment = { path, line, text: said.trim(), head };
    found.set(suggestionKey(comment), comment);
  }
  return [...found.values()];
}

/** The comments Claude suggested in a turn, each with a way to its line. */
export function SuggestedComments(props: { rest: readonly UIMessage[]; changed: ReadonlySet<string> | null }) {
  const { rest, changed } = props;
  return (
    <>
      {commentsIn(rest).map((c) => (
        <LinkErrors key={suggestionKey(c)}>
          <p className="kd-ask-note">
            Suggested a comment on{" "}
            <FileRefButton path={c.path} line={String(c.line)}>
              {nameOf(c.path)}:{c.line}
            </FileRefButton>
            {/* A comment there has no place in the review, so its words stand here. */}
            {changed?.has(c.path) === false && `, a file this pull request doesn't change: ${c.text}`}
          </p>
        </LinkErrors>
      ))}
    </>
  );
}

const NONE: AskedComment[] = [];

/** What Claude suggested in the session's conversation: the same list until it suggests more, as an answer streams. */
export function useAskedComments(claude: SessionClient | undefined): AskedComment[] {
  const last = useRef(NONE);
  return useSyncExternalStore(claude?.subscribe ?? nothing, () => {
    const now = claude ? commentsIn(claude.getSnapshot().messages) : NONE;
    const idOf = (c: AskedComment) => `${c.head} ${suggestionKey(c)}`;
    const before = last.current.map(idOf);
    const same = now.length === before.length && now.every((c, i) => idOf(c) === before[i]);
    if (!same) last.current = now;
    return last.current;
  });
}
const nothing = () => () => undefined;

/** The files the whole pull request changes and still has, by path: as last read while Files shows some pushes only (not `whole`). */
export function useChanged(files: readonly FileDiff[] | null, whole: boolean): ReadonlySet<string> | null {
  const last = useRef<{ files: readonly FileDiff[]; paths: ReadonlySet<string> } | null>(null);
  if (files && whole && files !== last.current?.files)
    last.current = { files, paths: new Set(files.filter((f) => f.status !== "deleted").map((f) => f.path)) };
  return last.current?.paths ?? null;
}

type TurnsProps = Pick<AskedTurnProps, "changed"> & {
  waits: boolean;
  turns: Turn[];
  busy: boolean;
  Turn: ComponentType<AskedTurnProps>;
};

/** The conversation, kept at its end as an answer streams in unless you scrolled up. */
function Turns({ turns, busy, waits, changed, Turn }: TurnsProps) {
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    if (list.current && atEnd.current) list.current.scrollTop = list.current.scrollHeight;
  });
  if (turns.length === 0) return null;
  return (
    <ol
      ref={list}
      className="kd-ask-turns"
      onScroll={({ currentTarget: el }) => {
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
      }}
    >
      {turns.map((t, i) => (
        <Turn
          key={t.user?.id ?? t.rest[0]?.id}
          turn={t}
          live={busy && i === turns.length - 1}
          waits={waits}
          changed={changed}
          Suggested={SuggestedComments}
        />
      ))}
    </ol>
  );
}

/** The card over the box, and whether what you write in the box closes it unanswered. */
export type Asks = { band: ReactNode; closes: boolean };

type ReviewChatProps = {
  claude: SessionClient;
  /** Its session isn't running, which the banner over the review says; the conversation stays. */
  stopped: boolean | undefined;
  question: ReturnType<typeof useQuestion>;
  /** Goes to a line in Files; throws when it can't. */
  onGo: OpenFileHandler;
  /** The files the pull request changes; null until they are read. */
  changed: ReadonlySet<string> | null;
  /** The review skill whose session it is (plan RV3); absent for the one you ask about the pull request. */
  skill?: string;
  /** What stands under the last turn once it is over. */
  after?: ReactNode;
  /** What it asks you, to answer here. */
  asks?: Asks;
  /** Draws a turn another way than as a question and its answer. */
  Turn?: ComponentType<AskedTurnProps>;
  placeholder?: string;
  /** What goes to its box: Ask Claude's own, unless said. */
  shortcut?: ShortcutId | undefined;
  /** Takes what starts with a slash, and answers whether it could; null when it is a question all the same. */
  onCommand?: ((text: string) => Promise<boolean> | null) | undefined;
};

/** Ask Claude: the session's conversation, then the box, whose question carries the lines selected. */
function ReviewChat(props: ReviewChatProps) {
  const { claude, stopped, onGo, skill, after, asks, Turn = AskedTurn, shortcut = "pull.ask", onCommand } = props;
  const { placeholder = skill ? `Message ${skill}` : "Ask Claude about this PR…" } = props;
  const chips = useKeys();
  const { text: written, setText, about, setAbout } = props.question;
  const { state, messages, queue } = useSyncExternalStore(claude.subscribe, claude.getSnapshot);
  // The first read the session was given is no question of yours, so it shows nowhere.
  const asked = messages.filter((m) => m.role !== "user" || !isFirstReadContext(textOf(m)));
  const turns = groupTurns(asked);
  const titles = useMemo(() => surfaceTitles(messages), [messages]);
  const error = state.error ?? state.authError;
  // A process that died mid-answer never said that it was done.
  const busy = state.busy && !stopped;
  const waits = state.cards.length > 0 || state.waitingSurfaces > 0;
  const box = useRef<HTMLInputElement>(null);
  // The buttons that go away when used leave the focus here, so the review still hears its keys.
  const then = (act: () => void) => () => {
    act();
    box.current?.focus();
  };

  const send = () => {
    const question = written.trim();
    if (!question || stopped) return;
    const clear = () => {
      setText((now) => (now === written ? "" : now));
      setAbout(null);
    };
    const ran = onCommand?.(question) ?? null;
    if (ran !== null) return void ran.then((did) => did && clear());
    if (asks?.closes) claude.sendInstead(questionText(question, about), []);
    else claude.sendChat(questionText(question, about));
    clear();
  };

  return (
    <FileLinkContext.Provider value={onGo}>
      <FilePlaceContext.Provider value="Files">
        <section className="kd-ask" aria-label={skill ?? "Ask Claude"}>
          <SurfaceTitles.Provider value={titles}>
            <Turns {...{ turns, busy, Turn }} waits={waits} changed={props.changed} />
          </SurfaceTitles.Provider>
          {!busy && after}
          {queue.map((q) => (
            <QueuedQuestion
              key={q.id}
              text={q.text}
              held={q.held}
              stopped={stopped}
              started={state.started}
              onSend={then(() => claude.sendQueuedNow(q.id))}
            />
          ))}
          {asks && state.cards.length > 0 ? null : <Waits state={state} />}
          {error && (
            <p className="kd-pulls-error" role="alert">
              {error}
            </p>
          )}
          {busy && !skill && (
            <span>
              <Button variant="secondary" onClick={then(() => claude.send({ type: "interrupt" }))}>
                Stop
              </Button>
            </span>
          )}
          {asks?.band}
          {about && (
            <span className="kd-ask-lines">
              <span>
                About{" "}
                <code title={about.path}>
                  {nameOf(about.path)}:{linesOf(about)}
                </code>
              </span>
              <Button
                variant="quiet"
                aria-label="Remove the lines from the question"
                onClick={then(() => setAbout(null))}
              >
                Remove
              </Button>
            </span>
          )}
          <label
            className="kd-ask-box"
            // Before the press lets the selection in the diffs go.
            onPointerDown={(e) => {
              const lines = selectedLines(e.currentTarget.closest(".kd-pull-review"));
              if (lines) setAbout(lines);
            }}
          >
            <input
              ref={box}
              className="kd-ask-input"
              aria-label={skill ? `Message ${skill}` : "Ask Claude about this PR"}
              placeholder={placeholder}
              value={written}
              disabled={stopped}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // The review's and the window's keys still act, but for those that type here.
                if (!e.metaKey && !e.ctrlKey && !isBound(e.nativeEvent)) e.stopPropagation();
                if (e.key === "Escape") e.currentTarget.blur();
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  send();
                }
              }}
            />
            <Kbd keys={chips(shortcut)} />
          </label>
        </section>
      </FilePlaceContext.Provider>
    </FileLinkContext.Provider>
  );
}

type Asking = Pick<ComponentProps<typeof AskUnder>, "stopped" | "changed" | "onGo">;

/** Draws the box under the lines asked about, where there is a session to ask. */
export const askUnder = ({ claude, ...rest }: Asking & { claude: SessionClient | undefined }) =>
  claude && ((box: AskBoxProps) => <AskUnder {...box} {...rest} claude={claude} Suggested={SuggestedComments} />);

/** Ask Claude, where there is a session to ask; nothing without one. */
export function AskBox({ claude, ...rest }: Omit<ReviewChatProps, "claude"> & { claude: SessionClient | undefined }) {
  return claude ? <ReviewChat {...rest} claude={claude} /> : null;
}

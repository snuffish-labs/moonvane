// Claude's answers to the comments you asked for changes with, in a session's Review (plan RV4, board RV-answers): the
// list of them in the file list's place, and the open one as a card under its line.

import type { FileDiff } from "@moonvane/core";
import type { AnswerState } from "@moonvane/core/protocol";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { commentWords } from "../../shared/plain-text.js";
import { Button } from "../../ui/components/Button.js";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { actOf, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { typing } from "../keys.js";
import { fileOf, placeIn } from "./answer-places.js";
import { codeOf, type DraftComment, lastLine, linesOf, placeKey, type SentComment, type Spot } from "./comments.js";
import type { Place } from "./Diffs.js";
import { CommentText, DraftLook, Drafts, type FileComments } from "./Drafts.js";
import { ListFilter } from "./FileFilter.js";
import { type GroupedRow, GroupedRows } from "./GroupedRows.js";
import { isGenerated } from "./generated.js";
import { backToWriting } from "./range.js";
import { lineWords } from "./Said.js";

type State = AnswerState | "none";
const stateOf = (c: SentComment): State => c.answer?.state ?? "none";

/** What needs you most first. */
const STATES: readonly { state: State; words: string; tone?: string }[] = [
  { state: "disagrees", words: "Disagrees", tone: "warning" },
  { state: "not-fixed", words: "Not fixed", tone: "warning" },
  { state: "none", words: "No answer yet" },
  { state: "fixed", words: "Fixed", tone: "success" },
];

function StateTag({ of }: { of: State }) {
  const its = STATES.find((s) => s.state === of);
  return (
    <span className="kd-pulls-tag" data-tone={its?.tone}>
      {its?.words}
    </span>
  );
}

/** What settling it is called: there is something to be done with only where Claude did it. */
const settleWords = (c: SentComment) => (stateOf(c) === "fixed" ? "Done" : "Leave it");

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** Where each comment shows, by its number, null for one with no line here; null while the changes are being read. */
type Places = ReadonlyMap<number, Spot | null> | null;

/** The comments a session keeps, and what tells it that you are done with one, by its number. */
export type SentKept = {
  sent: readonly SentComment[] | undefined;
  settle: (sessionId: string, n: number) => Promise<void>;
};

type Props = {
  sessionId: string;
  kept: SentKept;
  /** The changes shown; null while they are being read. */
  files: readonly FileDiff[] | null;
  /** A file's lines now. */
  lines: (file: FileDiff) => Promise<string[]>;
  drafts: readonly DraftComment[];
  /** Whether Review shows. */
  shown: boolean;
  /** Zen mode shows the changes alone. */
  zen: boolean;
  /** Where you are writing a comment. */
  writing: Spot | null;
  /** What a comment's box and a draft do. */
  acts: Pick<FileComments, "onWrite" | "onAdd" | "onDiscard">;
  root: RefObject<HTMLElement | null>;
  /** The filter box of whichever list shows. */
  filter: RefObject<HTMLInputElement | null>;
  go: (place: Place) => void;
  refocus: () => void;
  /** Opens a file that isn't among the changes. */
  open: (path: string, line: number) => Promise<void>;
  /** Puts away the list where it lies over the changes. */
  closeList: () => void;
  mac: boolean;
};

/** `sent` as it was while it says the same: the session's record comes anew each time anything in it changes. */
function useSame(sent: readonly SentComment[]): readonly SentComment[] {
  const key = JSON.stringify(sent);
  const [kept, setKept] = useState({ key, sent });
  if (kept.key === key) return kept.sent;
  setKept({ key, sent });
  return sent;
}

function usePlaces(sent: readonly SentComment[], files: Props["files"], lines: Props["lines"]): Places {
  const [places, setPlaces] = useState<Places>(null);
  const read = useRef(lines);
  read.current = lines;
  useEffect(() => {
    let current = true;
    if (files === null) return setPlaces(null);
    const linesOf = async (f: FileDiff) => (f.blob === null || f.binary ? [] : read.current(f));
    const place = async (c: SentComment): Promise<[number, Spot | null]> => {
      const file = fileOf(c, files);
      // Unread, its lines can still be among the ones the change took out.
      return [c.n, file ? placeIn(c, file, await linesOf(file).catch(() => [])) : null];
    };
    void Promise.all(sent.map(place)).then((all) => {
      if (current) setPlaces(new Map(all));
    });
    return () => {
      current = false;
    };
  }, [sent, files]);
  return places;
}

/** Whether `c` has no line among the files, which are read by then. */
const isOff = (places: Places, c: SentComment | undefined) => c !== undefined && places !== null && !places.get(c.n);

/** Whether the answers are the list that shows, and the switch to the other one. */
function useListed(sent: readonly SentComment[], shown: boolean, root: Props["root"]) {
  const [isListed, setListed] = useState(false);
  // You come to Review for the answers while there are any to settle; while it shows, the list stays as you have it.
  const toSettle = useRef(false);
  toSettle.current = sent.some((c) => c.answer && !c.settled);
  useEffect(() => {
    if (shown) setListed(toSettle.current);
  }, [shown]);

  // The switch is drawn anew with the other list, and the review's keys go with the focus.
  const toSwitch = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the other list is why there is a new switch.
  useLayoutEffect(() => {
    if (toSwitch.current) root.current?.querySelector<HTMLElement>(".kd-review-order [aria-pressed=true]")?.focus();
    toSwitch.current = false;
  }, [isListed]);
  const switchTo = (toAnswers: boolean) => {
    toSwitch.current = true;
    setListed(toAnswers);
  };
  return { isListed, switchTo };
}

/** Which comment is open, what comes after it, and the ways to go on from one. */
export function useAnswers(props: Props) {
  const { sessionId, kept, files, drafts, shown, zen, root, go, refocus, open, closeList, writing, mac } = props;
  const chips = useKeys(mac);
  const sent = useSame(kept.sent ?? []);
  const places = usePlaces(sent, files, props.lines);
  const { isListed, switchTo } = useListed(sent, shown, root);
  const [openN, setOpenN] = useState<number | null>(null);
  const [replying, setReplying] = useState<{ n: number; spot: Spot } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Its card takes the focus only when you went to it, and only where it stands under no line that would.
  const toCard = useRef(false);

  const current = sent.find((c) => c.n === openN);
  const placeOf = (c: SentComment) => places?.get(c.n) ?? null;
  const spotOf = ({ path, line, end, removed, ...c }: SentComment): Spot =>
    places?.get(c.n) ?? { path, line, removed, ...(end !== undefined && { end }) };
  const isReplied = (c: SentComment) => drafts.some((d) => d.replyTo === c.n);
  const inOrder = STATES.flatMap(({ state }) => sent.filter((c) => stateOf(c) === state));
  const at = inOrder.findIndex((c) => c.n === openN);
  /** The next answer to settle, round the end. */
  const next = [...inOrder.slice(at + 1), ...inOrder.slice(0, Math.max(at, 0))].find(
    (c) => c.answer && !c.settled && !isReplied(c),
  );

  /** Whether a draft replies to a comment that has no line here, so it stands with that over the files. */
  const isOver = (d: DraftComment) =>
    isOff(
      places,
      sent.find((c) => c.n === d.replyTo),
    );
  const isReply = replying !== null && writing === replying.spot;
  const isAbove = isOff(places, current);
  const writesOver = isAbove && isReply && openN === replying.n;
  // Zen mode hides the card, but never a reply you are writing with it.
  const over = isAbove && (writesOver || !zen) ? current : null;
  /** Its box goes with the card over the files, so with text in it you go back to that instead of on; an empty one goes. */
  const staysAtReply = () => {
    if (!writesOver) return false;
    if (backToWriting(root.current)) return true;
    props.acts.onWrite(null);
    return false;
  };

  const pick = (c: SentComment) => {
    if (c.n !== openN && staysAtReply()) return;
    closeList();
    setOpenN(c.n);
    const place = placeOf(c);
    if (place) return go(place);
    const isOpen = c.n === openN;
    toCard.current = !isOpen;
    if (isOpen) root.current?.querySelector<HTMLElement>("[data-answer]")?.focus();
  };
  const settleIt = (c: SentComment) => {
    if (c.n === openN) {
      if (staysAtReply()) return;
      // Before its card goes, which can hold the focus.
      if (next) pick(next);
      else {
        refocus();
        setOpenN(null);
      }
    }
    setError(null);
    kept.settle(sessionId, c.n).catch((err: unknown) => setError(`Couldn't settle the comment: ${errorText(err)}`));
  };
  const reply = (c: SentComment) => {
    // Another box with text in it stays the one you write in, and stays the reply it is.
    if (backToWriting(root.current)) return;
    closeList();
    setOpenN(c.n);
    const spot = spotOf(c);
    setReplying({ n: c.n, spot });
    props.acts.onWrite(spot);
  };
  const goTo = (path: string, line: number) => {
    const file = files && fileOf({ path }, files);
    if (file && file.status !== "deleted") go({ path: file.path, line });
    else open(path, line).catch((err: unknown) => setError(`Couldn't open ${path}: ${errorText(err)}`));
  };

  const card = (c: SentComment) => (
    <AnswerCard
      key={c.n}
      comment={c}
      spot={spotOf(c)}
      isPlaced={placeOf(c) !== null}
      takesFocus={toCard}
      onSettle={() => settleIt(c)}
      onReply={() => reply(c)}
      onGo={goTo}
      chip={chips("review.settle")}
    />
  );

  const rowOf = (c: SentComment): GroupedRow => {
    const spot = spotOf(c);
    const end = c.settled ? "Settled" : isReplied(c) ? "Reply drafted" : undefined;
    const key = c.n === openN ? { keys: chips("review.settle") } : {};
    const settles: MenuAction[] = [{ label: settleWords(c), ...key, onSelect: () => settleIt(c) }];
    return {
      key: String(c.n),
      // A suggestion that only takes lines out has no words.
      title: commentWords(c.text) || "Take these lines out",
      path: spot.path,
      place: `${nameOf(spot.path)}:${linesOf(spot)}`,
      ...(end && { end }),
      at: lineWords(spot).toLowerCase(),
      isDone: c.settled === true,
      menu: [[...(c.settled ? [] : settles), { label: "Reply", onSelect: () => reply(c) }]],
      onPick: () => pick(c),
    };
  };

  const scope = (label: string, toAnswers: boolean) => (
    <button
      type="button"
      className="kd-review-scope"
      aria-pressed={isListed === toAnswers}
      onClick={() => switchTo(toAnswers)}
    >
      {label}
    </button>
  );
  const order = sent.length > 0 && (
    <fieldset className="kd-review-scopes kd-review-order">
      <legend className="kd-sr-only">What the list shows</legend>
      {scope(`Files ${files?.filter((f) => !isGenerated(f)).length ?? 0}`, false)}
      {scope(`Answers ${sent.length}`, true)}
    </fieldset>
  );

  return {
    error,
    close: () => setOpenN(null),
    /** What the filter's key filters. */
    filters: isListed && sent.length > 0 ? "filter comments" : "filter files",
    /** Whether there is a list and something beside it: Claude can have answered without a change to show. */
    hasBody: files !== null && files.length + sent.length > 0,
    /** The list of them while it is the one that shows, else the files', which `files` draws under the switch. */
    list: (filesList: (order: ReactNode) => ReactNode): ReactNode =>
      isListed && sent.length > 0 ? (
        <AnswersList sent={inOrder} {...{ rowOf, order }} current={openN} box={props.filter} />
      ) : (
        filesList(order)
      ),
    /** What stands over the files: the open one when it has no line here, with your reply to it, and `none` without files. */
    above: (none: ReactNode) => (
      <>
        {over && (
          <section className="kd-review-conversation" aria-label="Claude's answer">
            {card(over)}
            <OverReplies
              acts={props.acts}
              drafts={drafts.filter((d) => d.replyTo === over.n)}
              writing={writesOver ? writing : null}
              picked={over.before ?? null}
              mac={mac}
            />
          </section>
        )}
        {files?.length === 0 && none}
      </>
    ),
    /** What the files show of it: the box you write in, unless it stands over them, their drafts, and the open card. */
    writing: writesOver ? null : writing,
    onFile: ({ path }: FileDiff) => {
      const place = zen || !current ? null : placeOf(current);
      return {
        drafts: drafts.filter((d) => d.path === path && !isOver(d)),
        ...(current &&
          place?.path === path && {
            keepDrawn: true,
            folded: false,
            notesAt: (spot: Spot) => spot.line === place.line && spot.removed === place.removed && card(current),
          }),
      };
    },
    /** `d` as the reply it is, when it was written in a reply's box. */
    asReply: (d: DraftComment): DraftComment => (isReply ? { ...d, replyTo: replying.n } : d),
    onKey: (e: KeyboardEvent): boolean => {
      if (zen || e.repeat || typing(e.target)) return false;
      const act = actOf(
        e.nativeEvent,
        {
          ...(next && { "review.nextAnswer": () => pick(next) }),
          ...(current && !current.settled && { "review.settle": () => settleIt(current) }),
        },
        mac,
      );
      if (!act) return false;
      e.preventDefault();
      act();
      return true;
    },
    hints: [
      ...(next ? [[[chips("review.nextAnswer")], "next answer"] satisfies KeyHint] : []),
      ...(current && !current.settled ? [[[chips("review.settle")], "settle it"] satisfies KeyHint] : []),
    ],
  };
}

/** Your replies to the comment that stands over the files, each at its own place, and the box you write one in. */
function OverReplies(props: {
  acts: Props["acts"];
  drafts: DraftComment[];
  writing: Props["writing"];
  picked: string[] | null;
  mac: boolean;
}) {
  const { acts, writing, picked, mac } = props;
  const at = (spot: Spot) => ({ ...spot, line: lastLine(spot) });
  return (
    <>
      {props.drafts.map((d) => (
        <Drafts
          key={`${placeKey(d)} ${d.text}`}
          comments={{ ...acts, drafts: [d], writing: null }}
          spot={at(d)}
          picked={null}
          mac={mac}
        />
      ))}
      {writing && <Drafts comments={{ ...acts, drafts: [], writing }} spot={at(writing)} picked={picked} mac={mac} />}
    </>
  );
}

/** The answers in the file list's place: how many you have settled, a filter, and the rows (board RV-answers). */
function AnswersList(props: {
  /** In the order their groups show. */
  sent: readonly SentComment[];
  rowOf: (c: SentComment) => GroupedRow;
  current: number | null;
  order: ReactNode;
  box: RefObject<HTMLInputElement | null>;
}) {
  const { sent, rowOf, current, order, box } = props;
  const [text, setText] = useState("");
  const query = text.trim().toLowerCase();
  const settled = sent.filter((c) => c.settled).length;
  const rows = sent
    .map((c) => ({ state: stateOf(c), row: rowOf(c), said: `${c.text} ${c.answer?.text ?? ""}` }))
    .filter(({ row, said }) => `${row.title} ${said} ${row.place}`.toLowerCase().includes(query));
  const groups = STATES.map(({ state }) => ({
    key: state,
    head: <StateTag of={state} />,
    rows: rows.filter((r) => r.state === state).map((r) => r.row),
  }));
  return (
    <nav className="kd-review-files" aria-label="Claude's answers">
      <div className="kd-review-files-head">
        {order}
        <p className="kd-review-progress-line">
          <span>
            {settled} of {sent.length} settled
          </span>
          <span className="kd-listed-from">your reviews</span>
        </p>
        <progress className="kd-review-progress" aria-label="Comments settled" value={settled} max={sent.length} />
        <ListFilter label="Filter comments" text={text} onText={setText} first=".kd-listed-row" box={box} />
      </div>
      <div className="kd-review-files-list">
        <GroupedRows {...{ groups }} current={current === null ? null : String(current)} picksOnMove={false} />
        {rows.length === 0 && (
          <div className="kd-tree-empty">
            <span>No comment matches “{text.trim()}”.</span>
            <Button variant="secondary" onClick={() => setText("")}>
              Clear filter
            </Button>
          </div>
        )}
      </div>
    </nav>
  );
}

/** Your comment and what Claude answered, with what you can do about it. */
function AnswerCard(props: {
  comment: SentComment;
  /** Where it shows, or was when it has no line here. */
  spot: Spot;
  isPlaced: boolean;
  /** Whether it is to take the focus as it comes, which it then has. */
  takesFocus: RefObject<boolean>;
  onSettle: () => void;
  onReply: () => void;
  onGo: (path: string, line: number) => void;
  chip: string;
}) {
  const { comment: c, spot, isPlaced, takesFocus, onSettle, onReply, onGo, chip } = props;
  const look = useContext(DraftLook);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (takesFocus.current) box.current?.focus({ preventScroll: true });
    takesFocus.current = false;
    box.current?.scrollIntoView?.({ block: "nearest" });
  }, [takesFocus]);
  const code = isPlaced ? null : codeOf(c);
  return (
    <article
      ref={box}
      className="kd-answer"
      data-answer={c.n}
      tabIndex={-1}
      aria-label={`Your comment on ${spot.path}`}
    >
      <header className="kd-answer-head">
        <StateTag of={stateOf(c)} />
        <b>You</b>
        <span className="kd-listed-end">
          {isPlaced ? lineWords(spot).toLowerCase() : `${c.path}:${linesOf(c)} · not in these changes`}
        </span>
      </header>
      {code !== null && <blockquote className="kd-review-quote">{code}</blockquote>}
      <CommentText text={c.text} before={c.before ?? null} />
      <div className="kd-answer-claude">
        <Spark size={16} />
        <div className="kd-answer-said">
          {c.answer ? look(c.answer.text) : <p>Claude hasn't answered this one yet.</p>}
          {c.answer && c.answer.changed.length > 0 && (
            <span className="kd-answer-places">
              {c.answer.changed.map(({ path, line }) => (
                <button key={`${path}:${line}`} type="button" title={path} onClick={() => onGo(path, line)}>
                  {nameOf(path)}:{line}
                </button>
              ))}
            </span>
          )}
        </div>
      </div>
      <span className="kd-draft-acts" data-box="">
        {!c.settled && (
          <Button variant="secondary" kbd={chip} onClick={onSettle}>
            {settleWords(c)}
          </Button>
        )}
        <Button variant="quiet" onClick={onReply}>
          Reply
        </Button>
      </span>
    </article>
  );
}

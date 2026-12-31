// Your comments in a review: the drafts under a line, the box one is written in, and a suggested change.

import { quoteOf } from "@moonvane/pulls/protocol";
import { type ComponentProps, createContext, type ReactNode, useContext, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu, type MenuAction, type MenuTop } from "../../ui/components/Menu.js";
import { isKey, useKeys } from "../bound-keys.js";
import { isMac, modKey } from "../keys.js";
import { useWritingBox } from "../markdown/Box.js";
import { useMarked } from "./commented.js";
import {
  type DraftComment,
  lastLine,
  linesOf,
  type Part,
  placeKey,
  type Spot,
  suggestionBlock,
  suggestionOf,
  wholeLines,
} from "./comments.js";
import { lineWords, Said } from "./Said.js";

/** Whether a comment shows under the line at `spot`: the last one it covers. */
const under = (c: Spot, spot: Spot) => c.path === spot.path && lastLine(c) === spot.line && c.removed === spot.removed;

/** A file's draft comments and the one being written; a read-only diff (a teammate's pull request) has none. */
export type FileComments = {
  drafts: DraftComment[];
  writing: Spot | null;
  /** The lines Claude is asked about in a box under them (RX15), marked while it is open. */
  asked?: Spot | null;
  onWrite: (spot: Spot | null) => void;
  onAdd: (draft: DraftComment) => void;
  onDiscard: (draft: DraftComment) => void;
  /** What a suggested change's mini diff says of where it goes, such as that the author can apply it. */
  suggestedNote?: string;
  /** On GitHub, which marks whole lines only, a comment on a part of them goes with a quote of it first. */
  quotesPart?: boolean;
};

/** What a pull request's drafts have and a session's don't: their words can be changed, and a push can move them. */
export type DraftEdits = {
  /** The words of the draft being edited; null for any other. */
  textOf: (draft: DraftComment) => string | null;
  /** Where a draft was written, "line 10", once a push has moved its line; null while it stands there. */
  wasOf: (draft: DraftComment) => string | null;
  onEdit: (draft: DraftComment) => void;
  onText: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
};
export const DraftEditing = createContext<DraftEdits | null>(null);

/** How the view around it draws a draft's words: as they will be read, once it says so. */
export const DraftLook = createContext<(words: string) => ReactNode>((words) => <p>{words}</p>);

/**
 * A draft's right-click menu around `children`: Edit where its words can be changed, what else the place offers (`also`),
 * and Discard. While its words are being changed the box has its own buttons, so there is none.
 */
export function DraftMenu({
  draft,
  onDiscard,
  also = [],
  onEdit,
  top = { kind: "none", label: "Your draft" },
  children,
  ...area
}: Omit<ComponentProps<typeof ContextMenu>, "top" | "groups"> & {
  draft: DraftComment;
  onDiscard: () => void;
  also?: MenuAction[];
  /** After Edit, for a place that doesn't show the draft's box itself. */
  onEdit?: () => void;
  top?: MenuTop;
  children: ReactNode;
}) {
  const edits = useContext(DraftEditing);
  const editing = !!edits && edits.textOf(draft) !== null;
  const edit = () => {
    edits?.onEdit(draft);
    onEdit?.();
  };
  const ways = [...(edits ? [{ label: "Edit", onSelect: edit }] : []), ...also];
  const discard = { label: "Discard", destructive: true, onSelect: onDiscard };
  return (
    <ContextMenu
      {...area}
      data-draft-menu=""
      top={top}
      groups={[ways, [discard]].filter((group) => group.length > 0)}
      onContextMenuCapture={(e) => editing && e.stopPropagation()}
    >
      {children}
    </ContextMenu>
  );
}

/** A draft's words with its buttons, Edit first; while it is edited, the box with its words in their place. */
export function EditableDraft(props: {
  draft: DraftComment;
  children: ReactNode;
  acts: (edit: ReactNode) => ReactNode;
}) {
  const { draft, children, acts } = props;
  const edits = useContext(DraftEditing);
  const text = edits?.textOf(draft) ?? null;
  if (edits && text !== null) return <EditBox text={text} edits={edits} />;
  const edit = edits && (
    <Button variant="quiet" onClick={() => edits.onEdit(draft)}>
      Edit
    </Button>
  );
  return (
    <>
      {children}
      {acts(edit)}
    </>
  );
}

/** Changing a draft's words: ⌘↵ saves them, Escape leaves them as they were. */
function EditBox({ text, edits }: { text: string; edits: DraftEdits }) {
  // Edit went with the focus, and so does the box when a push moves its draft: the new one takes it, but not from
  // where you went on to.
  const save = () => {
    if (text.trim()) edits.onSave();
  };
  const { written, markdownSwitch, onKeyDown } = useWritingBox({
    ...{ value: text, onChange: edits.onText, label: "Edit your draft", quiet: "while used" },
    ...{ onSend: save, onLeave: edits.onCancel },
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: catches Esc and Cmd+Enter across the box and its buttons.
    <div className="kd-draft-edit" data-editing="" onKeyDown={onKeyDown}>
      {written}
      <span className="kd-draft-acts" data-box="">
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={!text.trim()} onClick={save}>
          Save
        </Button>
        <Button variant="quiet" kbd="Esc" onClick={edits.onCancel}>
          Cancel
        </Button>
        {markdownSwitch}
      </span>
    </div>
  );
}

/** A line's draft comments and the box being written on it. */
export function Drafts({
  comments,
  spot,
  picked,
  mac,
  quoted = false,
  shows = "all",
}: {
  comments: FileComments;
  spot: Spot;
  /** The lines the box is on; null while they're read. */
  picked: string[] | null;
  mac: boolean;
  /** Whether a draft says which code it is on, where the file isn't there to mark it in, as in Overview's steps. */
  quoted?: boolean;
  /** Zen mode has the drafts under the change and the box under its line. */
  shows?: "all" | "box" | "drafts";
}) {
  const { drafts, writing, onWrite, onAdd, onDiscard, suggestedNote, quotesPart = false } = comments;
  return (
    <>
      {drafts
        .filter((d) => shows !== "box" && under(d, spot))
        .map((d) => (
          <DraftCard
            key={`${placeKey(d)} ${d.text}`}
            draft={d}
            quoted={quoted}
            said={shows === "drafts"}
            note={suggestedNote}
            onDiscard={() => onDiscard(d)}
          />
        ))}
      {shows !== "drafts" && writing && under(writing, spot) && (
        // Another range is another box, so it takes the focus as it opens.
        <CommentBox
          key={placeKey(writing)}
          spot={writing}
          picked={picked}
          note={suggestedNote}
          quotesPart={quotesPart}
          mac={mac}
          onAdd={onAdd}
          onCancel={() => onWrite(null)}
        />
      )}
    </>
  );
}

/** A comment you wrote, whose code lights up in the file while the card is pointed at or has the focus. */
function DraftCard(props: {
  draft: DraftComment;
  quoted: boolean;
  /** Under the change in zen mode. */
  said: boolean;
  note: string | undefined;
  onDiscard: () => void;
}) {
  const { draft, quoted, said, note, onDiscard } = props;
  const card = useRef<HTMLDivElement>(null);
  const [pointed, setPointed] = useState(false);
  const [focused, setFocused] = useState(false);
  // A comment on one line whole stands right under it, so only what is less or more than that stays marked.
  const rests = draft.part !== undefined || draft.end !== undefined;
  useMarked(card, draft, pointed || focused ? "held" : rests ? "quiet" : null);
  const was = useContext(DraftEditing)?.wasOf(draft) ?? null;
  const words = <CommentText text={draft.text} before={draft.before ?? null} note={note} />;
  const discard = (
    <Button variant="quiet" onClick={onDiscard}>
      Discard
    </Button>
  );
  return (
    <DraftMenu
      render={<article />}
      ref={card}
      draft={draft}
      onDiscard={onDiscard}
      className={said ? "kd-zen-said" : "kd-comment kd-review-draft"}
      onMouseEnter={() => setPointed(true)}
      onMouseLeave={() => setPointed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      {said ? (
        <Said at={`You · ${lineWords(draft).toLowerCase()}${was === null ? "" : ` · was ${was}`}`}>
          <EditableDraft
            draft={draft}
            acts={(edit) => (
              <p className="kd-draft-note">
                Draft, only you see it {edit} {discard}
              </p>
            )}
          >
            {words}
          </EditableDraft>
        </Said>
      ) : (
        <>
          <DraftHead at={draft} was={was} />
          {quoted && <Quote part={draft.part} />}
          <EditableDraft
            draft={draft}
            acts={(edit) => (
              <span className="kd-draft-acts">
                {edit}
                {discard}
              </span>
            )}
          >
            {words}
          </EditableDraft>
        </>
      )}
    </DraftMenu>
  );
}

/** The code a comment on part of its lines is about, where its file isn't there to mark it in. */
export const Quote = ({ part }: { part: Part | undefined }) =>
  part ? <blockquote className="kd-review-quote">{part.text}</blockquote> : null;

/** What GitHub gets above the words of a comment on a part of its lines, and why. */
function GoesAbove({ at, part }: { at: Spot; part: Part }) {
  const quote = quoteOf(part.text);
  if (quote === null) return null;
  return (
    <>
      <blockquote className="kd-review-above">{quote}</blockquote>
      <p className="kd-review-above-why">
        Goes above your words: GitHub marks {at.end === undefined ? "line" : "lines"} {linesOf(at)} whole.
      </p>
    </>
  );
}

/** Whose comment it is, and which lines one on a range covers; one on a single line sits under it. */
const DraftHead = ({ at, was = null }: { at: Spot; was?: string | null }) => (
  <header className="kd-comment-head kd-review-draft-head">
    <span>
      You · draft{at.end !== undefined && ` lines ${linesOf(at)}`}
      {was !== null && ` · was ${was}`}
    </span>
    <span>only you see it</span>
  </header>
);

/**
 * A suggested change as a mini diff (RX17): the lines commented on taken out, the block's lines put in, coloured as the
 * diff is. Without the lines it was written on (a teammate's, on lines the diff doesn't show), only what goes in. One the
 * author has `applied` has nothing left to do, so its lines are plain.
 */
export function SuggestedChange(props: {
  before: readonly string[] | null;
  after: readonly string[];
  note?: string | undefined;
  applied?: boolean;
}) {
  const { applied = false } = props;
  // The lines lose the indentation they all share, as the board draws them, so a deep method's lines don't wrap.
  const all = [...(props.before ?? []), ...props.after].filter((l) => l.trim() !== "");
  const shared = Math.min(...all.map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0));
  const cut = Number.isFinite(shared) ? shared : 0;
  const row = (kind: "del" | "add", line: string, i: number) => {
    const text = line.slice(cut);
    return (
      // Lines can repeat, so a line's place is its identity.
      <div key={`${kind}${i}`} className="kd-suggested-line" data-kind={applied ? undefined : kind}>
        <span className="kd-suggested-sign" aria-hidden="true">
          {applied ? "" : kind === "del" ? "−" : "+"}
        </span>
        {/* The tint and the sign say it to the eye only. */}
        {!applied && <span className="kd-sr-only">{kind === "del" ? "Out: " : "In: "}</span>}
        {text}
      </div>
    );
  };
  return (
    <figure className="kd-suggested" aria-label={applied ? "Suggested change, applied" : "Suggested change"}>
      <figcaption className="kd-suggested-head">
        <span>Suggested change</span>
        {applied ? <span>applied</span> : props.note && <span>{props.note}</span>}
      </figcaption>
      {props.before?.map((l, i) => row("del", l, i))}
      {props.after.map((l, i) => row("add", l, i))}
    </figure>
  );
}

/** A draft's text, with its suggested change, if any, as a mini diff under the words. */
export function CommentText({
  text,
  before,
  note,
}: {
  text: string;
  before: string[] | null;
  note?: string | undefined;
}) {
  const look = useContext(DraftLook);
  const suggested = suggestionOf(text);
  if (!suggested) return look(text);
  return (
    <>
      {suggested.prose && look(suggested.prose)}
      <SuggestedChange before={before} after={suggested.after} note={note} />
    </>
  );
}

/** Writing one comment: ⌘↵ adds it as a draft, `review.suggest` puts the picked lines in a suggested change, Escape drops it. */
function CommentBox({
  spot,
  picked,
  note,
  quotesPart,
  mac,
  onAdd,
  onCancel,
}: {
  spot: Spot;
  picked: string[] | null;
  note: string | undefined;
  quotesPart: boolean;
  mac: boolean;
  onAdd: (d: DraftComment) => void;
  onCancel: () => void;
}) {
  const chips = useKeys(mac);
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const selected = useRef<(() => [number, number]) | null>(null);
  const suggested = suggestionOf(text);
  // A suggested change replaces its lines whole, so that is what its comment is on.
  const at = suggested ? wholeLines(spot) : spot;
  useMarked(box, at, "held");
  const add = () => {
    if (text.trim()) onAdd({ ...at, text, ...(picked ? { before: picked } : {}) });
  };
  // On its own lines where the caret is, so the words around it stay as they were.
  const suggest = () => {
    if (!picked) return;
    const [from, to] = selected.current?.() ?? [text.length, text.length];
    const head = text.slice(0, from);
    const tail = text.slice(to);
    const block = `${head && !head.endsWith("\n") ? "\n" : ""}${suggestionBlock(picked)}${tail.startsWith("\n") ? "" : "\n"}`;
    setText(`${head}${block}${tail}`);
    field.current?.focus();
  };
  const { written, markdownSwitch, onKeyDown, field } = useWritingBox({
    ...{ value: text, onChange: setText, selected, onSend: add, onLeave: onCancel },
    label: `Comment on ${spot.path} ${spot.end === undefined ? "line" : "lines"} ${linesOf(spot)}`,
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates Esc and Cmd+Enter for controls inside the draft box.
    <div
      ref={box}
      className="kd-comment kd-review-draft kd-review-box"
      data-writing=""
      onKeyDown={(e) => {
        onKeyDown(e);
        if (isKey(e.nativeEvent, "review.suggest", mac) && !spot.removed) {
          e.preventDefault();
          suggest();
        }
      }}
    >
      <DraftHead at={at} />
      {quotesPart && !suggested && spot.part && <GoesAbove at={spot} part={spot.part} />}
      {written}
      {suggested && <SuggestedChange before={picked} after={suggested.after} note={note} />}
      <span className="kd-review-box-actions">
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!text.trim()} onClick={add}>
          Add to my review
        </Button>
        {!spot.removed && (
          <Button variant="secondary" kbd={chips("review.suggest")} disabled={!picked} onClick={suggest}>
            Suggestion
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={onCancel}>
          Cancel
        </Button>
        {markdownSwitch}
      </span>
    </div>
  );
}

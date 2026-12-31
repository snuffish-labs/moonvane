import type { InboxPull, SuggestedComment } from "@moonvane/azure-devops/protocol";
import type { Finding } from "@moonvane/core/protocol";
import { type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { DraftActs, DraftComment, FoldedDraft } from "../../ui/components/Comment.js";
import { Spark } from "../../ui/components/Spark.js";
import { actOf } from "../bound-keys.js";
import { CommentMarkdown } from "../chat/Markdown.js";
import { lineOver, putCursor } from "../code/code-field.js";
import { errorText } from "../error-text.js";
import { FIELDS } from "../keys.js";
import { useWritingBox } from "../markdown/Box.js";
import type { Spot } from "../review/comments.js";
import { Facts, FindingName, FindingTitle, sureOf } from "../review/Finding.js";
import { landOn } from "../review/move.js";
import { lineWords, Said } from "../review/Said.js";
import { hasSoFar } from "./by-claude.js";
import type { FoundComment } from "./findings.js";
import { type AskedComment, discardedKey, readHandled, suggestionKey, writeHandled } from "./handled-suggestions.js";

const KEYS = {
  "pull.nextSuggestion": "next",
  "pull.addSuggestion": "add",
  "pull.editSuggestion": "edit",
  "pull.discard": "discard",
} as const;

/** Whether a suggestion stands under the change zen mode shows. */
const isUp = (card: Element | undefined) => card?.matches(".kd-zen-said") === true && !card.closest("[hidden]");

/** Whether all of a card is in the diffs' view, so it could be read. */
function isInView(card: Element | undefined): boolean {
  const [at, pane] = [card, card?.closest(".kd-review-diffs")].map((el) => el?.getBoundingClientRect());
  return at !== undefined && pane !== undefined && at.top >= pane.top && at.bottom <= pane.bottom;
}

/** Changing a suggestion's words before you add it. */
function SuggestionBox(props: {
  of: Offered;
  text: string;
  onText: (text: string) => void;
  onAdd: () => void;
  onLeave: () => void;
}) {
  const { of, text, onText, onAdd, onLeave } = props;
  const { written, markdownSwitch, onKeyDown } = useWritingBox({
    ...{ value: text, onChange: onText, label: `Edit the suggestion on ${of.path} line ${of.line}` },
    ...{ onSend: onAdd, onLeave },
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the field and its switch
    <div className="kd-draft-edit" onKeyDown={onKeyDown}>
      {written}
      {markdownSwitch}
    </div>
  );
}

const look = (words: string) => <CommentMarkdown source={words} />;

/** What you did with a suggestion. */
export type Answer = "added" | "discarded";

/**
 * What a finding's card says: its facts, which are for you. `children`: the comment to its author while you change it,
 * which else shows once you have added it. In zen mode (`said`) there is no head to name it.
 */
const FindingBody = (props: {
  finding: Finding;
  twin: SuggestedComment | undefined;
  said: boolean;
  children: ReactNode;
}) => (
  <>
    {props.said && (
      <p className="kd-draft-head">
        <FindingName finding={props.finding} />
      </p>
    )}
    <Facts finding={props.finding} look={look} />
    {props.twin && <Twin of={props.twin} />}
    {props.children}
  </>
);

/** Says that Claude's first read found the same problem, with its words a click away (plan RV10, board RV-both). */
export function Twin({ of }: { of: SuggestedComment }) {
  const [isOpen, setOpen] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  // Its words push the card's buttons down, which may have been the last in view.
  useLayoutEffect(() => {
    if (isOpen) line.current?.closest("[data-suggestion]")?.scrollIntoView?.({ block: "nearest" });
  }, [isOpen]);
  return (
    <>
      <p ref={line} className="kd-finding-twin">
        Claude's first read found this too.
        <Button variant="quiet" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          {isOpen ? "Hide its words" : "Show its words"}
        </Button>
      </p>
      {isOpen && <CommentMarkdown source={of.text} />}
    </>
  );
}

/** Which suggestions of one source you handled, kept under `at`. */
function useHandled(at: string, onError: (message: string) => void) {
  const [handled, setHandled] = useState<Set<string>>(() => new Set());
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only for another pull request or push.
  useEffect(() => {
    try {
      setHandled(readHandled(at));
    } catch (err) {
      onError(`Couldn't read which suggestions you handled: ${errorText(err)}`);
    }
  }, [at]);
  const keep = (next: Set<string>) => {
    try {
      writeHandled(at, next);
    } catch (err) {
      onError(`Couldn't keep which suggestions you handled: ${errorText(err)}`);
    }
    setHandled(next);
  };
  return {
    left: <C extends SuggestedComment>(comments: readonly C[]) =>
      comments.filter((c) => !handled.has(suggestionKey(c))),
    discarded: <C extends SuggestedComment>(comments: readonly C[]) =>
      comments.filter((c) => handled.has(discardedKey(c))),
    answerOf: (c: SuggestedComment): Answer | null => {
      if (!handled.has(suggestionKey(c))) return null;
      return handled.has(discardedKey(c)) ? "discarded" : "added";
    },
    add: (comments: readonly SuggestedComment[], isDiscarded: boolean) => {
      const discarded = isDiscarded ? comments.map(discardedKey) : [];
      keep(new Set([...handled, ...comments.map(suggestionKey), ...discarded]));
    },
    /** A finding you added is left again, as its draft is gone. */
    leave: (key: string) => {
      if (!handled.has(key)) return;
      const next = new Set(handled);
      next.delete(key);
      keep(next);
    },
  };
}

/** `head`: the commit its line is in; absent for the first read's, which are of the latest push. */
type Offered = SuggestedComment & { head?: string | null } & Partial<Pick<FoundComment, "finding" | "twin">>;

const labelOf = ({ line, finding }: Offered) =>
  finding ? `Finding on line ${line}: ${finding.title}` : `Claude's suggestion on line ${line}`;

/** What one says while it is folded. */
const foldedWords = ({ text, finding }: Offered) =>
  finding ? { head: <FindingTitle finding={finding} />, text: sureOf(finding) } : { text };

/** Where one is that stands above the files. */
const Whereabouts = ({ of, isOld }: { of: Offered; isOld: boolean }) => (
  <p className="kd-review-thread-where">
    {of.path}, line {of.line}
    {isOld && ` · ${of.finding ? "found" : "suggested"} before the latest push`}
  </p>
);

type Options = {
  pull: InboxPull;
  /** What Claude suggested in the review session's conversation (RS3), offered after its first read's. */
  asked: readonly AskedComment[];
  /** What review skills found (plan RV2), offered before the rest. */
  found: readonly FoundComment[];
  /** The pull request's key, as its drafts are kept by. */
  pullKey: string;
  /** Whether the diff is read: until then nobody knows which lines show, so none goes above. */
  ready: boolean;
  /** Whether a line of the file as the pull request has it shows in the diff now. */
  isShown: (path: string, line: number) => boolean;
  /** Adds a suggestion, as Claude wrote it or as you edited it, to your drafts; `finding` is the key of a finding. */
  onAdd: (comment: Offered, finding: string | undefined) => void;
  onError: (message: string) => void;
  /** Gives the review itself the focus, for a suggestion that goes and has no file around it. */
  refocus: () => void;
};

/**
 * Claude's suggested comments, from a review skill (plan RV2), its first read of this push (plan M3 T4b) and the conversation, as dashed drafts only you see: under
 * their line, or above the files when the diff doesn't show it. Each one is added to your drafts (A), edited first (E)
 * or discarded (X); N goes to the next. Under its line, one shows folded until it is current (plan RX10), and a dot in
 * the gutter marks the line. Handled ones don't come back.
 */
export function useSuggestions({ pull, asked, found, pullKey, ready, isShown, onAdd, onError, refocus }: Options) {
  const ofRead = useHandled(`${pullKey}@${pull.head}`, onError);
  // The conversation outlives a push, so what you handled there does too.
  const ofChat = useHandled(`${pullKey}#chat@`, onError);
  const [current, setCurrent] = useState<string | null>(null);
  // Where the last handled one stood: the one after it is there now, and N goes on from it.
  const [resume, setResume] = useState(0);
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  // The focus brought the folded line into view; the card it unfolds to is taller.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another current suggestion is why it scrolls.
  useLayoutEffect(() => {
    // In braces: Chromium's returns a promise, which React would take for the effect's cleanup.
    const review = document.activeElement?.closest(".kd-review");
    review?.querySelector('[data-suggestion][data-current="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  const read = hasSoFar(pull.firstRead)?.comments ?? [];
  const known = new Set(read.map(suggestionKey));
  // A finding stands for the first read's comment on the same problem, so that one has no card of its own; but the one you
  // are on keeps it until you go on, as Claude may tell that they are the same while you change its words.
  const ofFound = new Set(found.map(suggestionKey));
  const twins = new Set(found.flatMap((c) => (c.twin ? [suggestionKey(c.twin)] : [])));
  const isOn = (key: string) => key === current || key === editing?.key;
  const alone = read.filter((c) => {
    const key = suggestionKey(c);
    return !ofFound.has(key) && (!twins.has(key) || isOn(key));
  });
  const fromChat = asked.filter((c) => !known.has(suggestionKey(c)));
  const foundLeft = ofChat.left(found);
  const offered: Offered[] = [...foundLeft, ...ofRead.left(alone), ...ofChat.left(fromChat)];
  // Its line may hold other code since the push, so it never stands under it.
  const isOld = (c: Offered) => c.head !== undefined && c.head !== pull.head;
  const placed = offered.filter((c) => !isOld(c));
  const handle = (c: Offered, isDiscarded: boolean) => {
    // Its card goes, and the focus would go with it to the page, where the review's keys don't work. Its line takes the
    // cursor, or its file the focus where it stands under none, so V and the motions go on from here.
    const inFocus = document.activeElement?.closest<HTMLElement>("[data-suggestion]");
    if (inFocus?.dataset.suggestion === suggestionKey(c)) {
      const [line, file] = [lineOver(inFocus), inFocus.closest<HTMLElement>(".kd-review-file")];
      if (line) putCursor(line);
      else if (file) file.focus({ preventScroll: true });
      else refocus();
    }
    setResume(offered.indexOf(c));
    // One in both is kept handled in both: the first read's goes at the next push, the conversation doesn't.
    const inRead = [c, ...(c.twin ? [c.twin] : [])].filter((r) => known.has(suggestionKey(r)));
    if (inRead.length > 0) ofRead.add(inRead, isDiscarded);
    if ([...found, ...asked].some((a) => suggestionKey(a) === suggestionKey(c))) ofChat.add([c], isDiscarded);
    setEditing(null);
  };
  /** Whether it was added: not when you emptied its box. */
  const add = (c: Offered): boolean => {
    const text = editing?.key === suggestionKey(c) ? editing.text.trim() : c.text;
    if (!text) return false;
    onAdd({ ...c, text }, c.finding && suggestionKey(c));
    handle(c, false);
    return true;
  };
  const discard = (c: Offered) => handle(c, true);
  const edit = (c: Offered) => {
    setCurrent(suggestionKey(c));
    setEditing({ key: suggestionKey(c), text: c.text });
  };

  /** What one says and what you can do with it: its comment, or the box it is changed in, whose keys are `onKeyDown`. */
  const open = (c: Offered) => {
    const key = suggestionKey(c);
    const text = editing?.key === key ? editing.text : null;
    // The box goes, so its suggestion takes the focus: A, E, X and N keep working on it.
    const leave = () => {
      document.activeElement?.closest<HTMLElement>("[data-suggestion]")?.focus();
      setEditing(null);
    };
    return {
      isEdited: text !== null,
      words:
        text === null ? (
          <CommentMarkdown source={c.text} />
        ) : (
          <SuggestionBox
            {...{ of: c, text }}
            onText={(next) => setEditing({ key, text: next })}
            onAdd={() => add(c)}
            onLeave={leave}
          />
        ),
      acts: { onAdd: () => add(c), onEdit: () => edit(c), onDiscard: () => discard(c) },
      onKeyDown: (e: KeyboardEvent) => {
        if (text === null) return;
        // The review's own keys (A, E, X, N, V) are letters typed here.
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          leave();
        }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          add(c);
        }
      },
    };
  };

  const card = (c: Offered, where: boolean, said = false) => {
    const key = suggestionKey(c);
    const { finding, twin } = c;
    const { isEdited, words, acts, onKeyDown } = open(c);
    // One being edited stays open, so what you typed doesn't go out of sight.
    const folded = !where && !said && current !== key && !isEdited;
    const body = finding ? <FindingBody {...{ finding, twin, said }}>{isEdited && words}</FindingBody> : words;
    return (
      <section
        key={key}
        aria-label={labelOf(c)}
        className={said ? "kd-zen-said" : "kd-review-suggestion"}
        data-suggestion={key}
        data-current={current === key}
        tabIndex={-1}
        // N, ]s and a click on the folded line all land here: the one with the focus is current.
        onFocus={(e) => e.target === e.currentTarget && setCurrent(key)}
      >
        {folded ? (
          <FoldedDraft
            {...foldedWords(c)}
            onOpen={(e) => e.currentTarget.closest<HTMLElement>("[data-suggestion]")?.focus()}
          />
        ) : (
          // biome-ignore lint/a11y/noStaticElementInteractions: catches Esc and Cmd+Enter across buttons while editing a suggestion.
          <div onKeyDown={onKeyDown}>
            {said ? (
              <Said who={<Spark size={12} />} at={lineWords({ line: c.line, removed: false })}>
                {body}
                <DraftActs add="secondary" {...acts} />
              </Said>
            ) : (
              <DraftComment {...acts} {...(finding && { head: <FindingName finding={finding} /> })}>
                {where && <Whereabouts of={c} isOld={isOld(c)} />}
                {body}
              </DraftComment>
            )}
          </div>
        )}
      </section>
    );
  };

  const on = (spot: Spot) => (spot.removed ? [] : placed.filter((c) => c.path === spot.path && c.line === spot.line));
  /** `said`: under the whole change, as zen mode has them. */
  const inline = (spot: Spot, said: boolean): ReactNode => on(spot).map((c) => card(c, false, said));
  // Decorative: the suggestion under the line says it in words.
  const mark = (spot: Spot): boolean => on(spot).length > 0;
  const rest = ready ? offered.filter((c) => isOld(c) || !isShown(c.path, c.line)) : [];
  const above: ReactNode = rest.length > 0 && (
    <section className="kd-review-conversation" aria-label="Claude's other suggestions">
      {rest.map((c) => card(c, true))}
    </section>
  );

  /** The suggestion the focus is in, or whose row in the list has it, else the current one; -1 for neither. */
  const indexOf = (target: Element) => {
    const { suggestion, listed } = target.closest<HTMLElement>("[data-suggestion], [data-listed]")?.dataset ?? {};
    const inFocus = suggestion ?? listed ?? current;
    return offered.findIndex((c) => suggestionKey(c) === inFocus);
  };
  const cardOf = (key: string, target: Element) => {
    const cards = target.closest(".kd-review")?.querySelectorAll<HTMLElement>("[data-suggestion]") ?? [];
    return [...cards].find((card) => card.dataset.suggestion === key);
  };
  const goTo = (c: Offered, target: Element) => {
    setCurrent(suggestionKey(c));
    const el = cardOf(suggestionKey(c), target);
    if (el) landOn(el, "suggestion");
  };
  /** The suggestions under the change zen mode shows, from the one after the last handled. */
  const upNow = (target: Element) => {
    const up = offered.filter((c) => isUp(cardOf(suggestionKey(c), target)));
    const from = up.findIndex((c) => offered.indexOf(c) >= resume);
    return from > 0 ? [...up.slice(from), ...up.slice(0, from)] : up;
  };
  /** The next suggestion becomes current, with the cursor on its line. */
  const next = (target: Element) => {
    const place = indexOf(target);
    const up = place === -1 ? upNow(target)[0] : undefined;
    const c = up ?? offered[(place === -1 ? resume : place + 1) % offered.length];
    if (c) goTo(c, target);
  };
  const ACTIONS = { add, edit, discard };

  /**
   * In zen mode, the suggestion a key means when the focus and the current one are elsewhere: the first under the change,
   * at once (`now`) when it stands alone in view, else the one that hides, which shows first.
   */
  const upFor = (target: Element, isNone: boolean, c: Offered | undefined) => {
    const isHidden = c !== undefined && cardOf(suggestionKey(c), target)?.closest("[hidden]") != null;
    if (!isNone && !isHidden) return null;
    const up = upNow(target);
    const first = up[0] ?? (isHidden ? c : undefined);
    return first ? { first, now: up.length === 1 && isInView(cardOf(suggestionKey(first), target)) } : null;
  };

  /** On the suggestion the focus is in, else the current one, else the next. */
  const act = (what: keyof typeof ACTIONS, target: Element) => {
    const place = indexOf(target);
    const c = offered[place === -1 ? resume % offered.length : place];
    const up = upFor(target, place === -1, c);
    if (up?.now) return ACTIONS[what](up.first);
    if (up) return goTo(up.first, target);
    // With none current, adding and discarding go to the next one first, so nothing is added or discarded for good before you could
    // read it.
    if (place === -1 && what !== "edit") next(target);
    else if (c) ACTIONS[what](c);
  };

  /** The review's keys with the suggestions' before them, while there are any. */
  const keys = (inner: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
    const target = e.target as Element;
    // In a box, such as your own comment or Post's sheet, a key is the box's.
    const what = target.closest(FIELDS) ? undefined : actOf(e.nativeEvent, KEYS);
    if (offered.length === 0 || !what) return inner(e);
    e.preventDefault();
    if (what === "next") next(target);
    // A held key would go on to suggestions you haven't read.
    else if (!e.repeat) act(what, target);
  };

  // For zen mode's end page, those of this push.
  const discarded = [...ofRead.discarded(alone), ...ofChat.discarded([...found, ...fromChat])].filter((c) => !isOld(c));
  return {
    inline,
    mark,
    above,
    keys,
    next,
    open,
    isOld,
    /** Brings one that is left into sight as the current one, in the review `from` is in. */
    show: goTo,
    /** The draft a finding was added as is gone, so it is left again; for its key. */
    leave: (key: string) => {
      ofChat.leave(key);
      const twin = found.find((c) => suggestionKey(c) === key)?.twin;
      if (twin) ofRead.leave(suggestionKey(twin));
    },
    /** What you did with a finding; null while it is left. */
    answerOf: ofChat.answerOf,
    current,
    left: offered.length,
    foundLeft: foundLeft.length,
    placed,
    discarded,
    paths: new Set(offered.map((c) => c.path)),
  };
}

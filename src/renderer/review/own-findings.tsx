// What review skills found in a session's own changes, in its Review (plan RV6, board RV-session-review): the list of them
// in the file list's place, and each as a card under its line. The ticks are the session's, so the chat shows the same.

import type { FileDiff } from "@moonvane/core";
import { SEVERITIES } from "@moonvane/core/protocol";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { OwnFinding, OwnReview } from "../../shared/findings.js";
import { Button } from "../../ui/components/Button.js";
import { FoldedDraft } from "../../ui/components/Comment.js";
import { Kbd } from "../../ui/components/Kbd.js";
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import { Spark } from "../../ui/components/Spark.js";
import { actOf, useKeys } from "../bound-keys.js";
import { isSelecting } from "../code/code-field.js";
import { errorText } from "../error-text.js";
import { modKey, typing } from "../keys.js";
import { useWritingBox } from "../markdown/Box.js";
import { SeverityTag } from "../parts/SeverityTag.js";
import type { DraftComment, SentComment, Spot } from "./comments.js";
import type { Place } from "./Diffs.js";
import { DraftLook } from "./Drafts.js";
import { Facts, FindingName, FindingTitle, sureOf } from "./Finding.js";
import { type GroupedRow, GroupedRows } from "./GroupedRows.js";
import { useOneFinding } from "./one-finding.js";
import { backToWriting, linesToAsk } from "./range.js";
import type { Told } from "./told.js";
import type { ShownFile } from "./unchanged.js";

/** What the session keeps of the reviews of its changes, and the bridge's `moonvane.review.tick` and `over`. */
export type OwnReviews = {
  reviews: readonly OwnReview[] | undefined;
  tick: (sessionId: string, by: string, n: number, ticked: boolean, text?: string) => Promise<void>;
  over: (sessionId: string, by: string) => Promise<void>;
};
export const NO_REVIEWS: OwnReviews = { reviews: undefined, tick: async () => undefined, over: async () => undefined };

/** One finding: `n` as Review knows it, beside your comments' numbers, and its place `at` in what `by` handed in. */
export type Found = { n: number; by: string; at: number; finding: OwnFinding };

/** The findings, the most serious first. */
export function useFound(reviews: readonly OwnReview[] | undefined): Found[] {
  // Below 0, where no comment of yours has its number, and its own for as long as Review shows: another review can end
  // while you read this one.
  const numbers = useRef(new Map<string, number>());
  return useMemo(() => {
    const numberOf = (key: string) => {
      const n = numbers.current.get(key) ?? -1 - numbers.current.size;
      numbers.current.set(key, n);
      return n;
    };
    const all = (reviews ?? []).flatMap((r) =>
      r.findings.map((finding, at): Found => ({ n: numberOf(`${r.by} ${r.at} ${at}`), by: r.by, at, finding })),
    );
    return SEVERITIES.flatMap((s) => all.filter((f) => f.finding.severity === s));
  }, [reviews]);
}

export const draftOf = ({ finding }: Found): DraftComment => ({
  ...{ path: finding.path, line: finding.line, removed: false, text: finding.text },
  ...(finding.before && { before: finding.before }),
});
/** One as a comment, for the place it shows at. */
export const placedAs = (f: Found): SentComment => ({ ...draftOf(f), n: f.n });

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
export const labelOf = ({ finding }: Found) => `Finding on line ${finding.line}: ${finding.title}`;

type Props = {
  sessionId: string;
  own: OwnReviews;
  found: readonly Found[];
  /** Where each shows, and which is open. */
  told: Told;
  /** The files that show. */
  files: readonly ShownFile[];
  /** Whether they are the list that shows. */
  isListed: boolean;
  order: ReactNode;
  /** Zen mode shows the changes alone. */
  zen: boolean;
  root: RefObject<HTMLElement | null>;
  go: (place: Place) => boolean;
  refocus: () => void;
  /** Puts away the list where it lies over the changes. */
  closeList: () => void;
  onChat: () => void;
  mac: boolean;
};

/** Which finding is open, what you can do with it, and the ways to go on to the next. */
export function useOwnFindings(props: Props) {
  const { sessionId, own, found, told, files, isListed, order, root, go, refocus, closeList, onChat, mac } = props;
  const chips = useKeys(mac);
  const { places, openN, setOpenN } = told;
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ n: number; text: string } | null>(null);

  const current = found.find((f) => f.n === openN);
  const next = found[(current ? found.indexOf(current) + 1 : 0) % Math.max(1, found.length)];
  const placeOf = (f: Found): Spot | null => places?.get(f.n) ?? null;
  const cardOf = (f: Found) => root.current?.querySelector<HTMLElement>(`[data-finding="${f.n}"]`);

  const pick = (f: Found) => {
    closeList();
    const place = placeOf(f);
    // At once: its card is taller than the line it was folded to.
    flushSync(() => setOpenN(f.n));
    if (place) go(place);
    else cardOf(f)?.focus({ preventScroll: true });
    cardOf(f)?.scrollIntoView?.({ block: "nearest" });
  };
  const tick = (f: Found, ticked: boolean, text?: string) => {
    setError(null);
    own.tick(sessionId, f.by, f.at, ticked, text).catch((err: unknown) => {
      setError(`Couldn't keep what you picked: ${errorText(err)}`);
    });
  };
  /** Answers it and goes on to the next, and stays at the last. */
  const answer = (f: Found, ticked: boolean) => {
    tick(f, ticked);
    const after = found[found.indexOf(f) + 1];
    if (after) pick(after);
  };
  const edit = (f: Found) => {
    if (backToWriting(root.current)) return;
    pick(f);
    setEditing({ n: f.n, text: f.finding.text });
  };
  /** Whether the lines you are at in the code are others than those of `f`, so that E is theirs. */
  const isElsewhere = (f: Found) => {
    const at = placeOf(f);
    const here = linesToAsk(root.current);
    return isSelecting() || (here !== null && (here.path !== at?.path || here.line !== at.line));
  };
  const leaveBox = () => {
    setEditing(null);
    refocus();
  };

  const one = useOneFinding({
    ...{ found, places, files, root, go, mac },
    onAt: setOpenN,
    onAnswer: tick,
    onEdit: edit,
    holds: () => editing !== null && backToWriting(root.current),
    onBack: (to, f) => (to === "chat" ? onChat() : pick(f)),
  });
  const zen = props.zen || one.on;

  const boxOf = (f: Found) =>
    editing?.n === f.n && (
      <EditBox
        of={f}
        text={editing.text}
        onText={(text) => setEditing({ n: f.n, text })}
        onSave={() => {
          if (!editing.text.trim()) return;
          tick(f, true, editing.text.trim());
          leaveBox();
        }}
        onCancel={leaveBox}
        mac={mac}
      />
    );
  const card = (f: Found, isOff: boolean) => (
    <FindingCard
      key={f.n}
      found={f}
      isOpen={isOff || f.n === openN}
      isOff={isOff}
      isCurrent={f.n === openN}
      onOpen={() => pick(f)}
      onFocus={() => setOpenN(f.n)}
      onTick={(ticked) => tick(f, ticked)}
      onEdit={() => edit(f)}
      onLeave={() => answer(f, false)}
      box={boxOf(f)}
      mac={mac}
    />
  );

  const rowOf = (f: Found): GroupedRow => {
    const { path, line, title, ticked } = f.finding;
    const at = placeOf(f)?.line ?? line;
    const key = (keys: string) => (f.n === openN ? { keys } : {});
    return {
      key: String(f.n),
      title,
      path,
      place: `${nameOf(path)}:${at}`,
      at: `line ${at}`,
      isDone: false,
      tick: { label: `Have Claude fix: ${title}`, isOn: ticked, onTick: (on) => tick(f, on) },
      menu: [
        [
          ticked
            ? { label: "Leave it", ...key(chips("review.settle")), onSelect: () => tick(f, false) }
            : { label: "Have Claude fix it", ...key(chips("review.fix")), onSelect: () => tick(f, true) },
          { label: "Edit", ...key(chips("review.edit")), onSelect: () => edit(f) },
        ],
      ],
      onPick: () => pick(f),
    };
  };
  // Asked for as Review opens, it waits for where they show.
  const toFirst = useRef(false);
  const [first] = found;
  useEffect(() => {
    if (!toFirst.current || !first || places === null) return;
    toFirst.current = false;
    // Its place is gone to at once, which React can't do during an effect.
    queueMicrotask(() => pick(first));
  });

  const toFix = found.filter((f) => f.finding.ticked);
  const off = zen || places === null ? [] : found.filter((f) => places.get(f.n) === null);
  const by = [...new Set(found.map((f) => f.by))];
  return {
    error,
    /** They show one at a time. */
    one: {
      ...one,
      /** From the open one, or from the chat from the first; `list`, from the list where it shows. */
      start: (from: "chat" | "list") => one.start((from === "list" && current) || first, from),
      card: one.on && current ? one.card(boxOf(current)) : null,
    },
    /** Whether the words of one are being changed. */
    isEditing: editing !== null,
    /** What Claude is to fix, as comments of yours. */
    toSend: toFix.map(draftOf),
    /** Goes to the first one, once it is known where that shows. */
    open: () => {
      toFirst.current = true;
    },
    /** The review was sent, so none is left. */
    close: () => Promise.all(by.map((skill) => own.over(sessionId, skill))),
    list: () => (
      <nav className="kd-review-files" aria-label="What a review skill found">
        <div className="kd-review-files-head">
          {order}
          <p className="kd-review-progress-line">
            <span>{toFix.length} to fix</span>
            <span className="kd-listed-from">{by.join(", ")}</span>
          </p>
          <Button variant="secondary" kbd={chips("pull.zen")} onClick={() => one.start(current ?? first, "list")}>
            One at a time
          </Button>
        </div>
        <div className="kd-review-files-list">
          <GroupedRows
            groups={SEVERITIES.map((s) => ({
              key: s,
              head: <SeverityTag of={s} />,
              rows: found.filter((f) => f.finding.severity === s).map(rowOf),
            }))}
            current={current ? String(current.n) : null}
            picksOnMove={false}
          />
        </div>
      </nav>
    ),
    /** Those with no line in what shows. */
    above: off.length > 0 && (
      <section className="kd-review-conversation" aria-label="Findings with no line here">
        {off.map((f) => card(f, true))}
      </section>
    ),
    /** What a file shows of them: each under its line. */
    onFile: ({ path }: FileDiff) => {
      const here = zen ? [] : found.filter((f) => placeOf(f)?.path === path);
      if (here.length === 0) return null;
      return {
        ...(here.some((f) => f.n === openN) && { keepDrawn: true, folded: false }),
        notesAt: (spot: Spot) =>
          here
            .filter((f) => placeOf(f)?.line === spot.line && placeOf(f)?.removed === spot.removed)
            .map((f) => card(f, false)),
      };
    },
    onKey: (e: KeyboardEvent): boolean => {
      if (zen || typing(e.target)) return false;
      const act = actOf(
        e.nativeEvent,
        {
          ...(next && (current || isListed) && { "review.nextAnswer": () => pick(next) }),
          ...(current && {
            "review.fix": () => answer(current, true),
            "review.settle": () => answer(current, false),
          }),
          ...(current && !isElsewhere(current) && { "review.edit": () => edit(current) }),
        },
        mac,
      );
      if (!act) return false;
      e.preventDefault();
      // Held down, it would go on to findings you haven't read.
      if (!e.repeat) act();
      return true;
    },
    hints: [
      ...(next && (current || isListed) ? [[[chips("review.nextAnswer")], "next finding"] satisfies KeyHint] : []),
    ],
  };
}

/** Changing what Claude is told of a finding. */
function EditBox(props: {
  of: Found;
  text: string;
  onText: (text: string) => void;
  onSave: () => void;
  onCancel: () => void;
  mac: boolean;
}) {
  const { of, text, onText, onSave, onCancel, mac } = props;
  const { written, markdownSwitch, onKeyDown, field } = useWritingBox({
    ...{ value: text, onChange: onText, label: `What Claude is told of: ${of.finding.title}` },
    ...{ onSend: onSave, onLeave: onCancel },
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, as it opens.
  useEffect(() => field.current?.focus(), []);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the field and its buttons
    <div className="kd-draft-edit" data-writing="" onKeyDown={onKeyDown}>
      {written}
      <span className="kd-review-box-actions">
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!text.trim()} onClick={onSave}>
          Save
        </Button>
        <Button variant="quiet" kbd="Esc" onClick={onCancel}>
          Cancel
        </Button>
        {markdownSwitch}
      </span>
    </div>
  );
}

/** One finding: a line until it is open, then its facts with its tick. */
function FindingCard(props: {
  found: Found;
  isOpen: boolean;
  /** It has no line here, so it says where it is. */
  isOff: boolean;
  /** The keys act on it. */
  isCurrent: boolean;
  onOpen: () => void;
  onFocus: () => void;
  onTick: (ticked: boolean) => void;
  onEdit: () => void;
  onLeave: () => void;
  /** The box its words are changed in, in its buttons' place. */
  box: ReactNode;
  mac: boolean;
}) {
  const { found, isOpen, isOff, isCurrent, onOpen, onFocus, onTick, onEdit, onLeave, box, mac } = props;
  const { finding, by, n } = found;
  const look = useContext(DraftLook);
  const chips = useKeys(mac);
  const key = (keys: string) => isCurrent && { kbd: keys };
  return (
    <section
      className="kd-review-suggestion"
      data-finding={n}
      aria-label={labelOf(found)}
      tabIndex={-1}
      onFocus={() => isOpen && onFocus()}
    >
      {isOpen ? (
        <article className="kd-comment kd-draft">
          <header className="kd-draft-head">
            <Spark size={12} />
            <FindingName finding={finding} note={by} />
          </header>
          {isOff && (
            <p className="kd-review-thread-where">
              {finding.path}, line {finding.line} · not in these changes
            </p>
          )}
          <Facts finding={finding} look={look} />
          {box || (
            <footer className="kd-draft-foot">
              <label className="kd-finding-tick">
                <input type="checkbox" checked={finding.ticked} onChange={(e) => onTick(e.target.checked)} />
                Claude fixes it
                {isCurrent && <Kbd keys={chips("review.fix")} />}
              </label>
              <Button variant="secondary" {...key(chips("review.edit"))} onClick={onEdit}>
                Edit
              </Button>
              <Button variant="quiet" {...key(chips("review.settle"))} onClick={onLeave}>
                Leave it
              </Button>
            </footer>
          )}
        </article>
      ) : (
        <FoldedDraft head={<FindingTitle finding={finding} />} text={sureOf(finding)} onOpen={onOpen} />
      )}
    </section>
  );
}

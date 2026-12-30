import type { Definitions, InboxPull } from "@moonvane/azure-devops/protocol";
import type { DiffLine, FileDiff } from "@moonvane/core";
import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import {
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Code } from "../../ui/components/Diff.js";
import { cursorAt, inCode, letGo } from "../code/code-field.js";
import { errorText } from "../error-text.js";
import { Findable } from "../find/Findable.js";
import { typing } from "../keys.js";
import { CodeLooks } from "../review/code-look.js";
import type { Place } from "../review/Diffs.js";
import { type Definition, definitionsOf } from "../review/definition.js";
import {
  markedUnder,
  type NamePlace,
  namesByFocus,
  namesSelected,
  namesUnder,
  onceColoured,
  type Pointer,
  uncolouredFile,
} from "../review/name-at.js";
import { useNear } from "../review/near.js";
import { openAt, useWholeFile, wholeFileProps } from "../review/whole-file.js";
import { type Use, usesOf } from "./used-in.js";

/** How long the pointer rests on a name before the peek opens, and how long it may be off both before it closes. */
const REST_MS = 400;
const LEAVE_MS = 300;
/** The lines the peek shows around a declaration: its comment above, and the start of its body. */
const ABOVE = 3;
const BELOW = 9;
/** A whole file is drawn this many lines at a time, those near the ones in sight: a long one can't stall the window. */
const BLOCK = 100;

type Answer =
  | { state: "looking" }
  | { state: "error"; message: string }
  | { state: "no-clone" }
  | { state: "found"; all: Definition[]; more: boolean };

type Asked = { place: NamePlace; by: "pointer" | "keys"; answer: Answer };

/** What it shows: the declaration (or the list to pick one from), its whole file, or the name's uses. */
type Peek = Asked & { picked: Definition | null; view: "around" | "whole" | "uses" };

type Ref = Pick<InboxPull, "organization" | "repositoryId" | "id">;

/** The declaration a peek is about: the one picked, or the only one. */
function shownIn({ answer, picked }: Peek): Definition | null {
  const all = answer.state === "found" ? answer.all : [];
  return picked ?? (all.length === 1 ? (all[0] ?? null) : null);
}

const textAt = ({ lines }: Definition, line: number) =>
  lines[line - 1]
    ?.map((t) => t.text)
    .join("")
    .trimEnd();

/** Uses that aren't a declaration, by text: Files may show an earlier push, where it is on another line. */
function withoutDeclared(uses: readonly Use[], answer: Answer): Use[] {
  const all = answer.state === "found" ? answer.all : [];
  return uses.filter((u) => !all.some((d) => d.path === u.path && textAt(d, d.line) === u.text.trimEnd()));
}

/** Whether the diff shows the file a definition is in, as it is there: not another push's, nor one with no lines drawn. */
function showsIt(files: readonly FileDiff[], at: Definition): boolean {
  const hunks = files.find((f) => f.path === at.path && f.status !== "deleted")?.hunks ?? [];
  const same = (l: DiffLine) => l.kind === "del" || (l.new !== undefined && textAt(at, l.new) === l.text.trimEnd());
  return hunks.length > 0 && hunks.every((h) => h.lines.every(same));
}

/** What answers ↵ itself: a line of code, a button, a link, a field, a row of the file tree, a menu, or a sheet over the review. */
const CONTROL =
  'button, a, summary, select, [role="button"], [role="treeitem"], [role^="menu"], [role="dialog"]:not(.kd-peek)';
const answersEnter = (target: EventTarget) =>
  typing(target) || inCode(target) || (target instanceof Element && target.closest(CONTROL) !== null);

/** Whether the cursor in code went elsewhere since it was `at`, as the arrow keys take it, which leave the focus. */
function cursorMoved(at: ReturnType<typeof cursorAt>): boolean {
  const now = cursorAt();
  return now?.row !== at?.row || now?.column !== at?.column;
}

/** Whether an answer is worth opening for a pointer that only rested on a name. */
const says = (a: Answer) => a.state !== "found" || a.all.length > 0;

/**
 * Peeking at a definition from the diff (plan RX18): resting the pointer on a function's or a type's name, or gd, which
 * also takes any other name on the line. `find` is main's search in the pull request's clone.
 */
export function usePeek(props: {
  /** The review the peek is in, which may not be the only one in the page. */
  root: RefObject<HTMLElement | null>;
  pull: Ref;
  find: ((pull: Ref, name: string, path: string) => Promise<Definitions>) | undefined;
  /** The files the diff shows, which say whether the pull request adds a line. */
  files: readonly FileDiff[];
  /** Whether Files compares two pushes, so the uses are those pushes' alone. */
  narrowed: boolean;
  /** Goes to a line of a file the diff shows. */
  go: (place: Place) => void;
}) {
  const { root, pull, find, files, narrowed, go } = props;
  const where = narrowed ? "in these pushes" : "in this PR";
  const [peek, setPeek] = useState<Peek | null>(null);
  const [open, setOpen] = useState(false);
  // Closed by going to a line, which takes the focus: the peek doesn't give it back then.
  const [went, setWent] = useState(false);
  // Where the pointer last moved; none once the focus moved after it, so gd reads what you used last.
  const pointer = useRef<(Pointer & { cursor: ReturnType<typeof cursorAt> }) | null>(null);
  // The names gd goes through while the peek is open.
  const turn = useRef<{ names: NamePlace[]; at: number }>({ names: [], at: 0 });
  // An answer to an older question is dropped.
  const asked = useRef(0);
  const resting = useRef<number | undefined>(undefined);
  const leaving = useRef<number | undefined>(undefined);
  const saidNoClone = useRef(false);
  const stopTimers = () => {
    window.clearTimeout(resting.current);
    window.clearTimeout(leaving.current);
    leaving.current = undefined;
  };
  useEffect(
    () => () => {
      window.clearTimeout(resting.current);
      window.clearTimeout(leaving.current);
    },
    [],
  );
  /** Closes a peek the pointer left; the name it may rest on by now still opens its own. */
  const hide = () => {
    leaving.current = undefined;
    asked.current += 1;
    setOpen(false);
  };
  const close = () => {
    stopTimers();
    hide();
  };
  const show = (next: Asked) => {
    // The answer to what the peek already is about leaves the uses open, which may be being read.
    const answered = next.answer.state !== "looking";
    setPeek((was) => ({ ...next, picked: null, view: answered && was?.place === next.place ? was.view : "around" }));
    setWent(false);
    setOpen(true);
  };
  const answerFor = async (search: NonNullable<typeof find>, place: NamePlace): Promise<Answer> => {
    try {
      const found = await search(pull, place.name, place.path);
      if (found.state === "no-clone") return found;
      return { state: "found", all: await definitionsOf(place, found.files), more: found.more };
    } catch (err) {
      return { state: "error", message: errorText(err) };
    }
  };
  /** Whether the pointer that rested on `place` still is there, and `answer` is news to someone who didn't ask. */
  const wanted = (place: NamePlace, answer: Answer): boolean => {
    if (!pointer.current || markedUnder(pointer.current)?.name !== place.name || !says(answer)) return false;
    if (answer.state !== "no-clone") return true;
    const first = !saidNoClone.current;
    saidNoClone.current = true;
    return first;
  };
  const lookAt = async (place: NamePlace, by: Peek["by"], names: NamePlace[]) => {
    if (!find) return;
    stopTimers();
    asked.current += 1;
    const mine = asked.current;
    if (by === "keys") show({ place, by, answer: { state: "looking" } });
    const answer = await answerFor(find, place);
    if (asked.current !== mine || (by === "pointer" && !wanted(place, answer))) return;
    // Once a peek the pointer opened is used, gd goes on along its line.
    if (by === "pointer") turn.current = { names, at: 0 };
    show({ place, by, answer });
  };
  const rest = () => {
    if (!pointer.current) return;
    const place = markedUnder(pointer.current);
    if (place && !(open && peek?.place.name === place.name)) void lookAt(place, "pointer", namesUnder(pointer.current));
  };
  const inPeek = (target: EventTarget) => target instanceof Element && target.closest(".kd-peek") !== null;
  const leaveSoon = () => {
    if (open && peek?.by === "pointer") leaving.current ??= window.setTimeout(hide, LEAVE_MS);
  };
  const onPointer = (e: MouseEvent) => {
    window.clearTimeout(resting.current);
    if (inPeek(e.target)) {
      stopTimers();
      return;
    }
    pointer.current = { over: e.target as Element, x: e.clientX, y: e.clientY, cursor: cursorAt() };
    // A press picks a line or selects text, and a peek gd opened stays until it is closed.
    if (e.type !== "mousemove" || e.buttons !== 0 || (open && peek?.by === "keys")) return;
    if (open && markedUnder(pointer.current)?.name === peek?.place.name) stopTimers();
    else leaveSoon();
    resting.current = window.setTimeout(rest, REST_MS);
  };
  /** gd: the next name in turn while its peek is open, else the first; what to say when there is none. */
  const lookUp = (): string | null => {
    const { names, at } = turn.current;
    const again = open && peek?.by === "keys" && names.length > 0;
    if (again) turn.current = { names, at: (at + 1) % names.length };
    else {
      const selected = namesSelected();
      const under = pointer.current && !cursorMoved(pointer.current.cursor) ? namesUnder(pointer.current) : [];
      turn.current = { names: [selected, under, namesByFocus()].find((l) => l.length > 0) ?? [], at: 0 };
    }
    const place = turn.current.names[turn.current.at];
    if (!place) return "No name to look up here";
    const uncoloured = uncolouredFile(place);
    if (uncoloured) {
      asked.current += 1;
      const mine = asked.current;
      onceColoured(uncoloured, () => asked.current === mine && lookUp());
      return null;
    }
    // A peek the pointer opened didn't take the focus, and an open one takes it no more by itself.
    if (open) root.current?.querySelector<HTMLElement>(".kd-peek")?.focus();
    void lookAt(place, "keys", turn.current.names);
    return null;
  };
  const leaveFor = (place: Place) => {
    setWent(true);
    close();
    go(place);
  };
  /** Shows something else in the peek, which is used from here on: it takes the focus and stays until it is closed. */
  const turnTo = (to: Partial<Peek>) => {
    if (!peek) return;
    stopTimers();
    root.current?.querySelector<HTMLElement>(".kd-peek")?.focus();
    setPeek({ ...peek, by: "keys", ...to });
  };
  const { name, path } = peek?.place ?? {};
  const uses = useMemo(() => (name && path ? usesOf(name, path, files) : []), [name, path, files]);
  const shown = peek && shownIn(peek);
  const used = peek ? withoutDeclared(uses, peek.answer) : [];
  // While the search runs the declaration counts as a use; when it was the only one, there is no list to go on showing.
  const view = peek?.view === "uses" && used.length === 0 ? "around" : peek?.view;
  const goToDefinition = () => {
    if (!shown) return;
    if (showsIt(files, shown)) leaveFor({ path: shown.path, line: shown.line });
    else turnTo({ view: "whole" });
  };
  const toggleUses = () => {
    if (used.length > 0) turnTo({ view: view === "uses" ? "around" : "uses" });
  };
  /** ↵ and ⇧↵ do what the peek's foot says; a held ↵ that picked a declaration doesn't go on to it. */
  const onEnter = (e: KeyboardEvent) => {
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || answersEnter(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.shiftKey) toggleUses();
    else goToDefinition();
  };
  return {
    lookUp,
    pointer: {
      onMouseMove: onPointer,
      onClick: onPointer,
      onMouseLeave: () => {
        window.clearTimeout(resting.current);
        pointer.current = null;
        leaveSoon();
      },
    },
    onFocus: () => {
      pointer.current = null;
    },
    /** Esc lets go of what is selected in an open peek, then closes it, and does nothing else: caught on its way in, before a box where you write drops its text. */
    onKeyDownCapture: (e: KeyboardEvent) => {
      if (open && e.key === "Enter") onEnter(e);
      if (!open || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      // As in the review itself: what is selected in the peek goes first.
      if (!inPeek(e.target) || !letGo(e)) close();
    },
    /** The review's other keys, which hear none that are pressed in the peek. */
    keys: (others: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
      if (!inPeek(e.target)) others(e);
    },
    view: (
      <Popover open={open} onOpenChange={(next) => !next && close()}>
        {peek && (
          <PopoverContent
            className="kd-peek"
            side="bottom"
            align="start"
            anchor={peek.place.at}
            aria-label={`Definition of ${peek.place.name}`}
            // A pointer resting on a name leaves the focus where you type or read.
            initialFocus={peek.by === "keys" ? "content" : "none"}
            // Used from here on, such as with ⌘F, so it stays when the pointer leaves the name.
            onFocus={() => peek.by === "pointer" && (stopTimers(), setPeek({ ...peek, by: "keys" }))}
            finalFocus={went ? "none" : "trigger"}
          >
            <PeekBody
              peek={{ ...peek, view: view ?? "around" }}
              files={files}
              uses={used}
              where={where}
              // The pressed button goes away: the peek takes the focus, so its keys and Tab go on from there.
              onPick={(picked) => turnTo({ picked, view: "around" })}
              onUse={leaveFor}
              onClose={close}
            />
            <Foot
              onGo={shown && view !== "whole" ? goToDefinition : null}
              uses={used.length}
              where={where}
              listed={view === "uses"}
              onUses={toggleUses}
            />
          </PopoverContent>
        )}
      </Popover>
    ),
  };
}

const addedLine = (files: readonly FileDiff[], { path, line }: Definition) =>
  files.some((f) => f.path === path && f.hunks.some((h) => h.lines.some((l) => l.kind === "add" && l.new === line)));

function PeekBody(props: {
  peek: Peek;
  files: readonly FileDiff[];
  uses: readonly Use[];
  where: string;
  onPick: (d: Definition | null) => void;
  onUse: (to: Place) => void;
  onClose: () => void;
}) {
  const { peek, files, uses, where, onPick, onUse, onClose } = props;
  const { answer, picked, view } = peek;
  const { name } = peek.place;
  const all = answer.state === "found" ? answer.all : [];
  const shown = shownIn(peek);
  return (
    <>
      <header className="kd-peek-head">
        <span className="kd-peek-where">
          {shown ? `${shown.path}:${shown.line}` : all.length > 0 ? `${all.length} declarations of ${name}` : name}
        </span>
        {shown && (
          <span className="kd-pill" data-state={addedLine(files, shown) ? "done" : undefined}>
            {addedLine(files, shown) ? "new in this PR" : "not changed here"}
          </span>
        )}
        {picked && (
          <Button variant="quiet" onClick={() => onPick(null)}>
            All {all.length}
          </Button>
        )}
        <Button variant="quiet" kbd="Esc" onClick={onClose}>
          Close
        </Button>
      </header>
      <Findable>
        {view === "uses" ? (
          <Uses name={name} where={where} uses={uses} onUse={onUse} />
        ) : !shown ? (
          <Candidates name={name} all={all} onPick={onPick} />
        ) : view === "whole" ? (
          <WholeFile key={`${shown.path}:${shown.line}`} at={shown} />
        ) : (
          <Around at={shown} />
        )}
      </Findable>
      <Note name={name} answer={answer} />
    </>
  );
}

/** What the peek leads to: the definition, unless it shows its whole file already (`onGo` null), and the uses. */
function Foot(props: { onGo: (() => void) | null; uses: number; where: string; listed: boolean; onUses: () => void }) {
  const { onGo, uses, where, listed, onUses } = props;
  if (!onGo && uses === 0) return null;
  return (
    <footer className="kd-peek-foot">
      {onGo && (
        <Button variant="quiet" kbd="↵" onClick={onGo}>
          Go to definition
        </Button>
      )}
      {uses > 0 && (
        <Button variant="quiet" kbd="⇧↵" aria-pressed={listed} onClick={onUses}>
          {uses} {uses === 1 ? "use" : "uses"} {where}
        </Button>
      )}
    </footer>
  );
}

/** What the peek says besides code: that it looks, found nothing or not everything, or couldn't look. */
function Note({ name, answer }: { name: string; answer: Answer }) {
  if (answer.state === "error")
    return (
      <p className="kd-review-error" role="alert">
        Couldn't look for {name}: {answer.message}
      </p>
    );
  const text = noteOf(name, answer);
  return (
    text && (
      <p className="kd-review-note" role="status">
        {text}
      </p>
    )
  );
}

function noteOf(name: string, answer: Exclude<Answer, { state: "error" }>): string | null {
  if (answer.state === "looking") return `Looking for ${name}…`;
  if (answer.state === "no-clone")
    return "MoonVane has no copy of this pull request's code yet. It comes with Claude's read.";
  const missed = answer.more ? "There were more matches than MoonVane reads." : "";
  if (answer.all.length > 0) return missed || null;
  return `No declaration of ${name} found in this pull request's code. ${missed}`.trim();
}

function Candidates(props: { name: string; all: readonly Definition[]; onPick: (d: Definition) => void }) {
  if (props.all.length === 0) return null;
  return (
    <ul className="kd-peek-list" aria-label={`Declarations of ${props.name}`}>
      {props.all.map((d) => (
        <li key={`${d.path}:${d.line}`}>
          <button type="button" className="kd-peek-pick" onClick={() => props.onPick(d)}>
            <span className="kd-peek-where">
              {d.path}:{d.line}
            </span>
            <code className="kd-peek-text">
              <Tokens line={d.lines[d.line - 1] ?? []} />
            </code>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The pull request's added lines that use the name, each a way to its line in the diff. */
function Uses(props: { name: string; where: string; uses: readonly Use[]; onUse: (to: Place) => void }) {
  return (
    <ul className="kd-peek-list" aria-label={`Uses of ${props.name} ${props.where}`}>
      {props.uses.map(({ path, line, text }) => (
        <li key={`${path}:${line}`}>
          <button type="button" className="kd-peek-pick" onClick={() => props.onUse({ path, line })}>
            <span className="kd-peek-where">
              {path}:{line}
            </span>
            <code className="kd-peek-text">{text.trim()}</code>
          </button>
        </li>
      ))}
    </ul>
  );
}

type Lines = Definition["lines"];

/** Lines of code with their numbers from `first` on, the declaration's marked. */
const CodeLines = ({ lines, first, at }: { lines: Lines; first: number; at: number }) =>
  lines
    .map((line, i) => ({ line, no: first + i }))
    .map(({ line, no }) => (
      <span key={no} className="kd-peek-line" data-no={no} data-at={no === at || undefined}>
        <code className="kd-peek-text">
          <Tokens line={line} />
          {/* An empty line's place for the cursor. */}
          {line.every((t) => t.text === "") && <br />}
        </code>
      </span>
    ));

/** The code around a declaration, with its line marked. */
function Around({ at }: { at: Definition }) {
  const { wrapLines } = useContext(CodeLooks);
  const box = useRef<HTMLPreElement>(null);
  const writes = useWholeFile(box);
  const first = Math.max(1, at.line - ABOVE);
  return (
    <pre ref={box} className="kd-peek-code" data-wrap={wrapLines || undefined} {...wholeFileProps(at.path)}>
      <CodeLines key={writes} lines={at.lines.slice(first - 1, at.line + BELOW)} first={first} at={at.line} />
    </pre>
  );
}

/** A declaration's whole file, for one the diff doesn't show, opened with the cursor on the declaration. */
function WholeFile({ at }: { at: Definition }) {
  const { wrapLines } = useContext(CodeLooks);
  const box = useRef<HTMLPreElement>(null);
  const writes = useWholeFile(box);
  // Only the box scrolls: scrollIntoView would move the diffs behind the peek too.
  useLayoutEffect(() => {
    const row = box.current?.querySelector("[data-at]");
    if (!box.current || !row) return;
    const above = row.getBoundingClientRect().top - box.current.getBoundingClientRect().top;
    box.current.scrollTop += above - box.current.clientHeight / 3;
    openAt(box.current, at.line);
  }, [at.line]);
  const starts = Array.from({ length: Math.ceil(at.lines.length / BLOCK) }, (_, i) => i * BLOCK);
  return (
    <pre ref={box} className="kd-peek-code" data-wrap={wrapLines || undefined} {...wholeFileProps(at.path)}>
      {starts.map((from) => (
        // Drawn afresh once an input method wrote in the lines.
        <Block key={`${from} ${writes}`} lines={at.lines.slice(from, from + BLOCK)} first={from + 1} at={at.line} />
      ))}
    </pre>
  );
}

/** Some lines of a whole file: until they come near, their text alone, which wraps the same and so holds their height. */
function Block({ lines, first, at }: { lines: Lines; first: number; at: number }) {
  const block = useRef<HTMLSpanElement>(null);
  const near = useNear(block, ".kd-peek-code");
  const drawn = near || (at >= first && at < first + lines.length);
  return (
    <span ref={block} className="kd-peek-block">
      {drawn ? (
        <CodeLines lines={lines} first={first} at={at} />
      ) : (
        <span className="kd-peek-line" data-no={first} data-later="">
          <code className="kd-peek-text">{lines.map((l) => l.map((t) => t.text).join("")).join("\n")}</code>
        </span>
      )}
    </span>
  );
}

const Tokens = ({ line }: { line: Definition["lines"][number] }) =>
  line.map((t, i) =>
    t.role ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
      <Code key={i} kind={t.role}>
        {t.text}
      </Code>
    ) : (
      t.text
    ),
  );

import type { Chapter } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, type ReactNode, useEffect, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { fuzzyMatch } from "../fuzzy.js";
import { useActiveInView, usePointerMoved } from "../in-view.js";
import { isMac, modKey, typing, windowKey } from "../keys.js";
import { gapsOf } from "../review/gaps.js";
import { isGenerated } from "../review/generated.js";
import { errorText } from "../review/menus.js";
import { type DiffSymbol, symbolsOf } from "../review/symbols.js";
import type { ReviewTab } from "./Threads.js";
import "../palette/palette.css";

const STATUS = { added: "A", deleted: "D", modified: "M", renamed: "M" } as const;

/** Where the palette goes: a file of the pull request, at its top or at one of its lines now. */
export type Place = { path: string; line: number | null };

type Row = {
  id: string;
  place: Place;
  /** Before the label in mono: a file's A, M or D, a symbol's mark; `says` reads a mark out. */
  tag: string;
  says?: string;
  label: ReactNode;
  detail: ReactNode;
  end?: ReactNode;
};
type Found = { group: string; rows: Row[]; none: string; reading?: true };
type FoundSymbol = DiffSymbol & { path: string };
type Symbols = { list: FoundSymbol[]; errors: string[] } | null;

/** A symbol's mark, as the board draws it: ƒ for a function, else its kind's first letter. */
const markOf = (kind: string) => (kind === "function" ? "ƒ" : kind.charAt(0).toUpperCase());

const nameAt = (path: string) => path.lastIndexOf("/") + 1;

/** `text` with the letters at `marks` marked, runs together. */
function Marked({ text, marks }: { text: string; marks: ReadonlySet<number> }) {
  const runs: { text: string; on: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = runs.at(-1);
    const on = marks.has(i);
    if (last?.on === on) last.text += text.charAt(i);
    else runs.push({ text: text.charAt(i), on });
  }
  return runs.map((r, i) =>
    r.on ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: a run's place in its text is its identity.
      <mark key={i} className="kd-palette-mark">
        {r.text}
      </mark>
    ) : (
      r.text
    ),
  );
}

/** The files `query` matches by name, then by path, best first; in the review's order for an empty query. */
function filesFor(query: string, files: readonly FileDiff[], chapters: readonly Chapter[] | null): Found {
  // A path's parts are words of their own, so `pay/pol` finds payments/policy.ts.
  const words = query.replaceAll("/", " ");
  const rows = files
    .flatMap((f) => {
      const at = nameAt(f.path);
      const match = fuzzyMatch(words, [f.path.slice(at), f.path]);
      if (!match) return [];
      const [inName = new Set<number>(), inPath = new Set<number>()] = match.marks;
      const chapter = chapters?.findIndex((c) => c.paths.includes(f.path)) ?? -1;
      const marks = new Set([...inName, ...[...inPath].map((i) => i - at)]);
      const row: Row = {
        id: f.path,
        place: { path: f.path, line: null },
        tag: STATUS[f.status],
        label: <Marked text={f.path.slice(at)} marks={marks} />,
        detail: (
          <>
            <Marked text={f.path.slice(0, Math.max(at - 1, 0))} marks={inPath} />
            {chapter >= 0 && `${at > 0 ? " · " : ""}ch ${chapter + 1}`}
          </>
        ),
        end: (
          <span className="kd-pull-counts">
            {f.added > 0 && <span data-kind="add">+{f.added}</span>}
            {f.removed > 0 && <span data-kind="del">−{f.removed}</span>}
          </span>
        ),
      };
      return [{ row, score: match.score }];
    })
    .sort((a, b) => b.score - a.score)
    .map((m) => m.row);
  const none = query.trim() ? `No file matches “${query.trim()}”.` : "There are no files to go to yet.";
  return { group: "Files in this PR", rows, none };
}

/** The symbols `query` matches by name, best first; in the review's order for an empty query. */
function symbolsFor(query: string, symbols: Symbols): Found {
  const group = "Symbols added or changed";
  if (symbols === null) return { group, rows: [], none: "Reading the symbols…" };
  const rows = symbols.list
    .flatMap((s) => {
      const match = fuzzyMatch(query, [s.name]);
      if (!match) return [];
      const row: Row = {
        id: `${s.path}:${s.line} ${s.name}`,
        place: { path: s.path, line: s.line },
        tag: markOf(s.kind),
        says: s.kind,
        label: <Marked text={s.name} marks={match.marks[0] ?? new Set()} />,
        detail: `${s.state} · ${s.path}:${s.line}`,
      };
      return [{ row, score: match.score }];
    })
    .sort((a, b) => b.score - a.score)
    .map((m) => m.row);
  const none = query.trim()
    ? `No symbol matches “${query.trim()}”.`
    : "No function, class or type is declared on an added or changed line.";
  return { group, rows, none };
}

/** The open file's lines now, read once `:` is typed: they say whether a line the diff hides is there. */
type Whole = { state: "reading" } | { state: "read"; length: number } | { state: "error"; message: string };

/**
 * The line typed after `:` in the open file; past the file's end its last line, and the nearest line the diff shows
 * where the file couldn't be read.
 */
function lineFor(typed: string, file: FileDiff | undefined, whole: Whole): Found {
  const group = "Go to line";
  if (!file) return { group, rows: [], none: "No file is open." };
  const name = file.path.slice(nameAt(file.path));
  if (!/^\d+$/.test(typed)) return { group, rows: [], none: `Type a line number of ${name}.` };
  const wanted = Number(typed);
  const shown = file.hunks.flatMap((h) => h.lines.flatMap((l) => (l.kind !== "del" && l.new ? [l.new] : [])));
  const to = (line: number, why?: string): Found => ({
    group,
    rows: [
      {
        id: "line",
        place: { path: file.path, line },
        tag: ":",
        label: `Line ${line} of ${name}`,
        detail: line === wanted ? file.path : `${why} · ${file.path}`,
      },
    ],
    none: "",
  });
  if (shown.includes(wanted)) return to(wanted);
  if (gapsOf(file).length > 0 && whole.state !== "error") {
    if (whole.state === "reading") return { group, rows: [], none: `Reading ${name}…`, reading: true };
    if (whole.length > 0) return to(Math.min(Math.max(wanted, 1), whole.length), `${name} has no line ${wanted}`);
  }
  if (shown.length === 0) return { group, rows: [], none: `The diff shows no lines of ${name} as it is now.` };
  const nearest = shown.reduce((best, n) => (Math.abs(n - wanted) < Math.abs(best - wanted) ? n : best));
  return to(nearest, `The nearest the diff shows to line ${wanted}`);
}

/** Reads `file` once `on`, and again when it is another file; one with no gaps is all in its diff. */
function useWhole(on: boolean, file: FileDiff | undefined, lines: (blob: string) => Promise<string[]>): Whole {
  // Kept with the blob it is of, so what one file's read said isn't taken for another's.
  const [read, setRead] = useState<{ blob: string; whole: Whole } | null>(null);
  const blob = on && file && gapsOf(file).length > 0 ? file.blob : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the blob names the file; `lines` is new on every draw.
  useEffect(() => {
    if (blob === null) return;
    let live = true;
    lines(blob).then(
      (all) => live && setRead({ blob, whole: { state: "read", length: all.length } }),
      (err: unknown) => live && setRead({ blob, whole: { state: "error", message: errorText(err) } }),
    );
    return () => {
      live = false;
    };
  }, [blob]);
  return read !== null && read.blob === blob ? read.whole : { state: "reading" };
}

/** The files' symbols, read once `on`: each file whole, since a hunk alone doesn't say what is a method. */
function useSymbols(on: boolean, files: readonly FileDiff[], lines: (blob: string) => Promise<string[]>): Symbols {
  const [symbols, setSymbols] = useState<Symbols>(null);
  const key = files.map((f) => `${f.path} ${f.blob}`).join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` names the files; their list is new on every draw.
  useEffect(() => {
    if (!on) return;
    let live = true;
    setSymbols(null);
    const read = async (f: FileDiff) => symbolsOf(f, gapsOf(f).length > 0 && f.blob ? await lines(f.blob) : null);
    const toRead = files.filter((f) => !isGenerated(f) && !f.binary);
    void Promise.allSettled(toRead.map(read)).then((all) => {
      if (!live) return;
      const list: FoundSymbol[] = [];
      const errors: string[] = [];
      all.forEach((r, i) => {
        const path = toRead[i]?.path ?? "";
        if (r.status === "fulfilled") list.push(...r.value.map((s) => ({ ...s, path })));
        else errors.push(`${path}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
      });
      setSymbols({ list, errors });
    });
    return () => {
      live = false;
    };
  }, [on, key]);
  return symbols;
}

/**
 * The review's go-to palette: ⌘P (Ctrl+P off the Mac) opens it from anywhere in the window but a text field or a sheet.
 * `show` brings a place's diffs up; once Files draws them, `go` brings the place into view.
 */
export function useGoTo(props: {
  /** Whether this is the review the window's keys act on: a session's may be hidden, or quiet beside another. */
  active: boolean;
  tab: ReviewTab;
  lens: "files" | "chapters";
  show: (place: Place) => void;
  go: (place: Place, keep: boolean) => void;
}) {
  const { active, tab, lens, show, go } = props;
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  const [going, setGoing] = useState<{ place: Place; keep: boolean } | null>(null);
  useEffect(() => {
    if (!active) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (windowKey(e, isMac()) !== "p" || typing(e.target)) return;
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);
  useEffect(() => {
    if (tab !== "files" || lens !== "files" || going === null) return;
    go(going.place, going.keep);
    setGoing(null);
  }, [tab, lens, going, go]);
  const onGo = (place: Place, keep: boolean) => {
    if (!keep) setOpen(false);
    show(place);
    setAt(place.path);
    setGoing({ place, keep });
  };
  return {
    /** Goes to a place as the palette does, for what else leads to one, such as the peek. */
    to: (place: Place) => onGo(place, false),
    /** The file it last went to, by path. */
    at,
    /** Whether a file folds: one marked viewed does, but not while this is where it went. */
    folded: (path: string, viewed: boolean) => viewed && at !== path,
    /** Forgets `path`, as when it is marked viewed there. */
    leave: (path: string) => at === path && setAt(null),
    palette: (of: Omit<Parameters<typeof GoTo>[0], "onGo" | "onClose">) =>
      active && open && <GoTo {...of} onGo={onGo} onClose={() => setOpen(false)} />,
  };
}

/**
 * The palette inside a review (⌘P, plan RX8): the pull request's files; after `@`, the symbols it adds or changes; after
 * `:`, a line of the open file. ↵ goes there and closes, ⌘↵ goes there and stays.
 */
export function GoTo(props: {
  files: readonly FileDiff[];
  chapters: readonly Chapter[] | null;
  /** The file in view, whose lines `:` goes to. */
  current: FileDiff | undefined;
  lines: (blob: string) => Promise<string[]>;
  onGo: (place: Place, keep: boolean) => void;
  onClose: () => void;
}) {
  const { files, chapters, current, lines, onGo, onClose } = props;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // A short file ⌘↵ went to may not scroll far enough up to be the one in view, so it is remembered.
  const [stayed, setStayed] = useState<string | null>(null);
  const go = (place: Place, keep: boolean) => {
    if (keep) setStayed(place.path);
    onGo(place, keep);
  };
  const typed = query.trimStart();
  const forSymbols = typed.startsWith("@");
  const symbols = useSymbols(forSymbols, files, lines);
  const forLine = typed.startsWith(":");
  const file = files.find((f) => f.path === stayed) ?? current;
  const whole = useWhole(forLine, file, lines);
  const found = forSymbols
    ? symbolsFor(typed.slice(1), symbols)
    : forLine
      ? lineFor(typed.slice(1).trim(), file, whole)
      : filesFor(typed, files, chapters);
  const { rows } = found;
  const picked = rows[Math.min(active, rows.length - 1)];
  // ↵ on a hidden line before the file is read: it goes there once the read says the line is there.
  const [early, setEarly] = useState<{ keep: boolean } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the read's end is why it goes; `go` is new on every draw.
  useEffect(() => {
    if (early === null || whole.state === "reading") return;
    setEarly(null);
    if (picked && whole.state === "read") go(picked.place, early.keep);
  }, [early, whole.state]);
  const idOf = (row: Row) => `kd-goto-${rows.indexOf(row)}`;
  useActiveInView(picked && idOf(picked), rows.map((r) => r.id).join("\n"));
  const moved = usePointerMoved();
  const mac = isMac();
  const enter = (keep: boolean) => {
    if (picked) go(picked.place, keep);
    else if (found.reading) setEarly({ keep });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step !== 0 && rows.length > 0) {
      e.preventDefault();
      setActive((i) => (Math.min(i, rows.length - 1) + step + rows.length) % rows.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      enter(e.metaKey || e.ctrlKey);
    }
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-palette"
        aria-label="Go to"
        initialFocus=".kd-palette-find"
        // The review's keys (V, Esc back to the inbox) must not hear what is typed here.
        onKeyDown={(e: KeyboardEvent) => e.stopPropagation()}
      >
        <div className="kd-palette-search">
          <svg className="kd-goto-icon" width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 14 14" />
          </svg>
          <input
            className="kd-palette-find"
            role="combobox"
            aria-expanded="true"
            aria-controls="kd-goto-list"
            aria-activedescendant={picked && idOf(picked)}
            aria-label="Go to a file of this pull request"
            placeholder="Go to a file of this pull request"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
              setEarly(null);
            }}
            onKeyDown={onKeyDown}
          />
          <span className="kd-palette-hint">
            <Kbd keys={modKey(mac, "P")} />
          </span>
        </div>
        {forSymbols &&
          symbols?.errors.map((message) => (
            <p key={message} className="kd-review-error" role="alert">
              Couldn't read the symbols of {message}
            </p>
          ))}
        {forLine && whole.state === "error" && (
          <p className="kd-review-error" role="alert">
            Couldn't read {file?.path}: {whole.message}
          </p>
        )}
        <div className="kd-palette-group" aria-hidden="true">
          {found.group}
        </div>
        <div id="kd-goto-list" className="kd-palette-list" role="listbox" aria-label={found.group}>
          {rows.length === 0 && <p className="kd-palette-note">{found.none}</p>}
          {rows.map((row) => (
            // Keys stay in the search box (aria-activedescendant); a click goes there too.
            // biome-ignore lint/a11y/useKeyWithClickEvents: ↑ ↓ ↵ are handled on the combobox that owns this list.
            <div
              key={row.id}
              id={idOf(row)}
              className="kd-palette-item"
              role="option"
              tabIndex={-1}
              aria-selected={row === picked}
              onClick={(e) => go(row.place, e.metaKey || e.ctrlKey)}
              onMouseMove={(e) => moved(e) && setActive(rows.indexOf(row))}
            >
              <span
                className="kd-goto-tag"
                data-tag={row.says ? undefined : row.tag}
                aria-hidden={row.says !== undefined}
              >
                {row.tag}
              </span>{" "}
              {/* The spaces are for a screen reader, which would run the parts together. */}
              {row.says && <span className="kd-sr-only">{row.says}</span>}{" "}
              <span className="kd-palette-label kd-goto-label">{row.label}</span>{" "}
              <span className="kd-goto-detail">{row.detail}</span> {row.end}
            </div>
          ))}
        </div>
        <p className="kd-palette-foot">
          <span>↵ open</span>
          <span>{modKey(mac, "↵")} open and stay here</span>
          <span>@ symbols</span>
          <span>: go to line</span>
          <span>Esc close</span>
        </p>
      </DialogContent>
    </Dialog>
  );
}

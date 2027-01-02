// The Library (plan LB5; boards LB-library-list and LB-library-pictures): the surface templates of your projects and
// your own, as a list or as pictures, with the picked one whole in the panel at the right.

import type { ProviderId } from "@moonvane/core/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { Bookmark, TriangleAlert } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { ShelfRef, Shelves, TemplateDraft, TemplateRef } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import type { MenuAction, MenuSubmenu } from "../../ui/components/Menu.js";
import type { Report } from "../../ui/components/ReportButton.js";
import { isAside, layerOpen } from "../../ui/sheet-open.js";
import { type Chips, isKey, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { useFindField } from "../find/find-key.js";
import { markedRuns } from "../find/marked-runs.js";
import { modKey, typing } from "../keys.js";
import { type Column, GroupedList, ListGroup, ListRow } from "../list/ListGroup.js";
import { usePanelSize, useWidth } from "../panel-size.js";
import { providerName } from "../parts/provider-badge.js";
import { type PickedTemplate, sendTemplate } from "../parts/use-template.js";
import { stepTabs } from "../tabs.js";
import { folderName, shortPath } from "../window/sessions.js";
import { type DraftActs, DraftPanel, DraftShelf, useDraftActs } from "./Drafts.js";
import { KitList, MacroPanel } from "./Kit.js";
import { type Drew, draftsShown, isBlank, useDrafts, useDrawn } from "./read-drafts.js";
import "./library.css";
import { type Maker, MakeTemplate, NewTemplate } from "./make/MakeView.js";
import type { StartSources } from "./make/StartFrom.js";
import { Pictures } from "./Pictures.js";
import { type KitTab, type LibraryAt, type ShelfTab, templateKey } from "./place.js";
import { RenameTemplate } from "./RenameTemplate.js";
import {
  type Group,
  groupsOf,
  type KitRow,
  kitGroups,
  kitShown,
  problemText,
  type Row,
  shownGroups,
  usedAgo,
} from "./shelves.js";
import { type Source, type Target, type TemplateActs, TemplatePanel } from "./TemplatePanel.js";

type Mode = "list" | "pictures";

/** Where the page keeps how the Library shows its templates, as it keeps a panel's size (decision 0065). */
const MODE = "moonvane.library.view";

/** List or Pictures, as you left it on this computer. */
function useMode(): [Mode, (mode: Mode) => void] {
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem(MODE) === "pictures" ? "pictures" : "list"));
  const keep = (to: Mode) => {
    localStorage.setItem(MODE, to);
    setMode(to);
  };
  return [mode, keep];
}

/** The shelves as main lists them, read again whenever their files change; null until the first read. */
function useShelves(templates: TemplatesBridge) {
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const held = useRef(0);
  const missed = useRef(false);
  const read = useCallback(
    (beforeSet?: () => void) => {
      missed.current = false;
      return templates.list().then(
        (all) => {
          beforeSet?.();
          setShelves(all);
          setError(null);
        },
        (err: unknown) => setError(`Couldn't read the templates: ${errorText(err)}`),
      );
    },
    [templates],
  );
  // Hold onChange reads while an action changes a file so shelves don't refresh before the new picked key is known.
  const hold = useCallback(
    async <T,>(run: () => Promise<T>): Promise<T> => {
      held.current += 1;
      try {
        return await run();
      } finally {
        held.current -= 1;
        if (held.current === 0 && missed.current) {
          missed.current = false;
          void read();
        }
      }
    },
    [read],
  );
  useEffect(() => {
    void read();
    return templates.onChange(() => {
      if (held.current > 0) missed.current = true;
      else void read();
    });
  }, [templates, read]);
  return { shelves, error, read, hold };
}

/** The source of each of `rows`, by its key, read once for a file as it last changed; none for one that is still read. */
function useSources(templates: TemplatesBridge, rows: readonly Row[]): ReadonlyMap<string, Source> {
  const read = useRef(new Map<string, Source>());
  const asked = useRef(new Set<string>());
  const [, setDrawn] = useState(0);
  const idOf = (row: Row) => `${row.key} ${row.template.changed}`;
  const wanted = rows.map(idOf).join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `wanted` says which rows these are.
  useEffect(() => {
    for (const row of rows) {
      const id = idOf(row);
      if (asked.current.has(id)) continue;
      asked.current.add(id);
      void templates
        .read(row.at)
        .then(
          (source): Source => ({ source }),
          (err: unknown): Source => ({ error: `Couldn't read the template: ${errorText(err)}` }),
        )
        .then((got) => {
          read.current.set(id, got);
          setDrawn((n) => n + 1);
        });
    }
  }, [templates, wanted]);
  const got = new Map<string, Source>();
  for (const row of rows) {
    const one = read.current.get(idOf(row));
    if (one) got.set(row.key, one);
  }
  return got;
}

/** Their names aren't written over them: each says what it is. */
const COLUMNS: readonly Column[] = [
  { name: "What it is for", width: "minmax(0, 200px)", ultra: "minmax(0, 320px)", quiet: true },
  { name: "Last used", width: "40px", numeric: true, quiet: true },
];

/** "2d", as History's rows say an age. */
const usedCell = (used: number | null, now: number) =>
  used === null ? "never" : usedAgo(used, now).replace(/^used (just )?| ago$/g, "");

/** What a shelf says in place of the templates it can't show. */
function ShelfNotes({ group }: { group: Group }) {
  return (
    <>
      {group.untrusted && group.at.shelf === "project" && (
        <p className="kd-library-note">
          MoonVane reads nothing of this kit until you trust the project settings of {shortPath(group.at.folder)} for
          good, on the card a session there starts with.
        </p>
      )}
      {group.problems.map((problem) => (
        <p key={problem} className="kd-library-error" role="alert">
          {problem}
        </p>
      ))}
    </>
  );
}

type RowMenu = readonly (readonly (MenuAction | MenuSubmenu)[])[];

function TemplateList(props: {
  groups: readonly Group[];
  shown: Row | undefined;
  query: string;
  now: number;
  saysOf: (row: Row) => string | null;
  onPick: (row: Row) => void;
  menuOf: (row: Row) => RowMenu;
}) {
  const { groups, shown, query, now, saysOf, onPick, menuOf } = props;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (
    <GroupedList columns={COLUMNS}>
      {groups.map((group) => (
        <ListGroup key={group.tab} title={group.title} count={group.rows.length}>
          {(group.untrusted || group.problems.length > 0) && (
            <li className="kd-library-shelf-says">
              <ShelfNotes group={group} />
            </li>
          )}
          {group.rows.map((row) => {
            const { name, used, problem } = row.template;
            return (
              <ListRow
                key={row.key}
                icon={problem ? <TriangleAlert className="kd-library-broken" /> : <Bookmark />}
                title={name}
                marked={
                  words.length > 0 &&
                  markedRuns(name, words).map((r) => (r.on ? <mark key={r.at}>{r.text}</mark> : r.text))
                }
                number=""
                picked={row.key === shown?.key}
                onFocus={() => onPick(row)}
                onPick={() => onPick(row)}
                onOpen={() => onPick(row)}
                columns={COLUMNS}
                cells={[problem ? problemText(problem) : (saysOf(row) ?? undefined), usedCell(used, now)]}
                menu={{ top: { kind: "none", label: name }, groups: menuOf(row) }}
              />
            );
          })}
        </ListGroup>
      ))}
    </GroupedList>
  );
}

/** The top bar: the title, the shelves, list or pictures, and the search. */
function Head(props: {
  field: RefObject<HTMLInputElement | null>;
  tabs: readonly { tab: ShelfTab; label: string; title?: string }[];
  shelf: ShelfTab;
  onShelf: (to: ShelfTab) => void;
  /** Begins a new template; null while you are at it. */
  onNew: (() => void) | null;
  /** Null under Macros and Tokens, which are lists alone, and while you make a template. */
  mode: Mode | null;
  onMode: (to: Mode) => void;
  query: string;
  onQuery: (q: string) => void;
  toList: () => boolean;
  chips: Chips;
}) {
  const { field, tabs, shelf, onShelf, onNew, mode, onMode, query, onQuery, toList, chips } = props;
  // The first Esc empties the field, the second goes to the templates; with none there, it is the window's to leave it.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && query) onQuery("");
    else if (!(e.key === "Escape" || e.key === "Enter" || e.key === "ArrowDown") || !toList()) return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <header className="kd-library-head">
      <h1 className="kd-library-title">Library</h1>
      <div className="kd-library-shelves">
        <RadioGroup
          className="kd-tab-strip"
          aria-label="Shelf"
          value={shelf}
          onValueChange={(v) => onShelf(tabs.find((t) => t.tab === v)?.tab ?? "all")}
        >
          {tabs.map((t) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={t.tab} className="kd-tab" title={t.title}>
              {/* While you make a template its tab is picked already, and then leads back to the shelf. */}
              <Radio value={t.tab} className="kd-sr-only" onClick={() => t.tab === shelf && onShelf(t.tab)} />
              {t.label}
            </label>
          ))}
        </RadioGroup>
        {/* While you make a template, ⇥ goes from field to field. */}
        {onNew && <Kbd keys="⇥" />}
      </div>
      {onNew && (
        <Button variant="primary" onClick={onNew}>
          New template
        </Button>
      )}
      {/* Stays without its switch, so the search keeps its place. */}
      <div className="kd-library-mode">
        {mode !== null && (
          <>
            <RadioGroup
              className="kd-segmented"
              aria-label="Show the templates as"
              value={mode}
              onValueChange={(v) => onMode(v === "pictures" ? "pictures" : "list")}
            >
              {(["list", "pictures"] as const).map((m) => (
                // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
                <label key={m} className="kd-segment">
                  <Radio value={m} className="kd-sr-only" />
                  {m === "list" ? "List" : "Pictures"}
                </label>
              ))}
            </RadioGroup>
            <Kbd keys={chips("library.view")} />
          </>
        )}
      </div>
      <label className="kd-library-find">
        <input
          ref={field}
          type="search"
          aria-label="Search names and what they are for"
          placeholder="Search names and what they are for"
          spellCheck={false}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <Kbd keys={query ? "Esc" : chips("library.find")} />
      </label>
    </header>
  );
}

const PANEL = ".kd-library-panel";
const TEMPLATES = ".kd-library-main";

/** Whether a key is the Library's: pressed in it, or on what the window holds it in while nothing in it has the focus. */
function isOurs(e: globalThis.KeyboardEvent, view: HTMLElement): boolean {
  // It stays drawn, out of sight, behind Settings and the Tour.
  if (isAside(view) || e.defaultPrevented || typing(e.target)) return false;
  return e.target instanceof Node && (view.contains(e.target) || e.target.contains(view)) && !layerOpen(view);
}

interface ViewActs {
  find: () => void;
  /** Null under Macros and Tokens, which are a list alone. */
  view: (() => void) | null;
  /** Null while no template is picked. */
  edit: (() => void) | null;
  rename: (() => void) | null;
  remove: (() => void) | null;
  /** ↵ and ⌘↵ on the picked one: use the template in a new session and in the one shown last, or open the draft as a view
   * and as a session; null where that can't be. */
  inNew: (() => void) | null;
  inLast: (() => void) | null;
  /** Saves the picked draft, or the change to the picked template; null for a template without one, and while it can't be. */
  save: (() => void) | null;
  /** Empties the search; null while it is empty. */
  clear: (() => void) | null;
  /** Shows the shelf before or after, for ⇥; null while you make a template, where ⇥ goes from field to field. */
  step: ((e: globalThis.KeyboardEvent) => void) | null;
}

/** L or → goes from the list into the panel, whose buttons ⇥ then steps through, and H or ← back. */
function crossing(e: globalThis.KeyboardEvent, view: HTMLElement): (() => void) | null {
  const from = (inside: string) => e.target instanceof Element && e.target.closest(inside) !== null;
  const into = (e.key === "l" || e.key === "ArrowRight") && from(TEMPLATES);
  const back = (e.key === "h" || e.key === "ArrowLeft") && from(PANEL);
  if (!into && !back) return null;
  const to = view.querySelector<HTMLElement>(
    into ? `${PANEL} button:not(:disabled)` : `${TEMPLATES} [data-view-focus]`,
  );
  return to && (() => to.focus());
}

/** Where ↵ uses the picked template: on it. Elsewhere ↵ presses what has the focus. */
function usedIn(e: globalThis.KeyboardEvent): "inNew" | "inLast" | null {
  if (e.key !== "Enter" || e.altKey || e.shiftKey || e.repeat) return null;
  if (!(e.target instanceof Element && e.target.closest(`${TEMPLATES} [data-view-focus]`))) return null;
  return e.metaKey || e.ctrlKey ? "inLast" : "inNew";
}

/** What one of the Library's keys that can be changed does; undefined for any other key. */
function onOwnKey(e: globalThis.KeyboardEvent, acts: ViewActs): (() => void) | null | undefined {
  // Held down, these would go on to the template after, and from list to pictures and back.
  if (e.repeat && (isKey(e, "library.delete") || isKey(e, "library.view"))) return null;
  if (isKey(e, "library.find")) return acts.find;
  if (isKey(e, "library.view")) return acts.view;
  if (isKey(e, "library.edit")) return acts.edit;
  if (isKey(e, "library.rename")) return acts.rename;
  if (isKey(e, "library.delete")) return acts.remove;
  if (isKey(e, "library.save")) return acts.save;
  return undefined;
}

/** What a key does in the Library, if anything. */
function actOn(e: globalThis.KeyboardEvent, view: HTMLElement, acts: ViewActs): (() => void) | null {
  const own = onOwnKey(e, acts);
  if (own !== undefined) return own;
  const used = usedIn(e);
  if (used) return acts[used];
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  if (e.key === "Escape") return acts.clear;
  // In the panel ⇥ goes through its buttons as it does anywhere.
  if (e.key === "Tab") {
    const { step } = acts;
    return !step || (e.target instanceof Element && e.target.closest(PANEL)) ? null : () => step(e);
  }
  return crossing(e, view);
}

/** The Library's own keys, on the window: with no template to focus, the focus is outside the view. */
function useViewKeys(view: RefObject<HTMLElement | null>, acts: ViewActs) {
  const latest = useRef(acts);
  latest.current = acts;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const at = view.current;
      const act = at && isOurs(e, at) ? actOn(e, at, latest.current) : null;
      if (!act) return;
      // ⇥ says for itself whether there was a shelf to step to.
      if (e.key !== "Tab") e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);
}

/** The least the templates and the panel each keep, in pixels. */
const PANEL_MIN = 360;
const TEMPLATES_MIN = 400;

/** What the keys do to the picked template or draft: nothing while none is picked. */
function keysOf(
  act: TemplateActs | null,
  /** The change to it that waits in Drafts. */
  waits: DraftActs | null,
  draft: DraftActs | null,
): Pick<ViewActs, "edit" | "rename" | "remove" | "inNew" | "inLast" | "save"> {
  // A draft has no name to change: its surface has a title, and Name and save gives it the rest. ↵ opens it.
  if (draft) {
    const { remove, asView, asSession, save } = draft;
    return { edit: null, rename: null, remove, inNew: asView, inLast: asSession, save };
  }
  return {
    edit: act?.edit ?? null,
    rename: act?.rename ?? null,
    remove: act?.remove ?? null,
    inNew: act?.inNew ?? null,
    inLast: act?.inLast?.use ?? null,
    save: waits?.save ?? null,
  };
}

/** The keys that are about the picked template, for what it can be used in, or about the picked draft. */
const usesOf = (act: TemplateActs | null, draft: DraftActs | null, chips: Chips, mac: boolean): KeyHint[] =>
  draft
    ? [[["↵"], "open as a view"], ...(draft.asSession ? [[[modKey(mac, "↵")], "open as a session"] as const] : [])]
    : [
        ...(act?.inNew ? [[["↵"], "use in a new session"] as const] : []),
        ...(act?.inLast ? [[[modKey(mac, "↵")], "use in the last session"] as const] : []),
        ...(act ? [[[chips("library.edit")], "edit"] as const, [[chips("library.rename")], "rename"] as const] : []),
      ];

/** The keys that act where you are, for the view's foot. */
function hintsOf(
  picked: boolean,
  mode: Mode | null,
  shelves: boolean,
  use: readonly KeyHint[],
  chips: Chips,
): KeyHint[] {
  const find: KeyHint = [[chips("library.find")], "find"];
  const step: KeyHint[] = shelves ? [[["⇥"], "switch shelf"]] : [];
  // Macros and tokens are a list, with nothing to do to them here.
  if (mode === null) return [[["J", "K"], "next, previous"], find, ...step];
  if (!picked) return [find, ...step];
  const move: KeyHint[] =
    mode === "list"
      ? [
          [["J", "K"], "next, previous"],
          [["L", "H"], "to the panel, back"],
        ]
      : [[["H", "J", "K", "L"], "move"]];
  return [...move, ...use, find, ...step];
}

type Asks = { picked?: string; says?: string };

/** A session's name as short as a menu's row takes, which doesn't cut it itself. */
const cut = (name: string) => (name.length > 24 ? `${name.slice(0, 23).trimEnd()}…` : name);

/** The session the window showed last, while it runs: `open` shows it and sends it a message. */
type LastSession = { name: string; cwd: string; open: (message: string) => Promise<void> };

/** Where a template can be used from here. */
type UseIn = {
  /** Goes to New session with the template on its message, where you say what this case is about. */
  inNew: (template: PickedTemplate) => void;
  last: LastSession | undefined;
  /** Says what went wrong once the window shows the session, where the Library's own line is gone. */
  notice: (text: string) => void;
};

/**
 * What can be done to a template, from its panel, its menu and the keys. Each change is one main makes to a file; the
 * shelves are then read again, and `onDone` hears which template to show.
 */
function useTemplateActs(given: {
  templates: TemplatesBridge;
  shelves: Shelves | null;
  read: (beforeSet?: () => void) => Promise<void>;
  hold: <T>(run: () => Promise<T>) => Promise<T>;
  chips: Chips;
  mac: boolean;
  provider?: ProviderId | undefined;
  use: UseIn;
  /** Has the draft that changes a template, by its id. */
  edit: (at: TemplateRef) => Promise<string>;
  onEdit: (draft: string, row: Row) => void;
  onPicked: (key: string) => void;
  onDone: () => void;
}) {
  const { templates, shelves, read, hold, chips, mac, provider, use, edit, onEdit, onPicked, onDone } = given;
  const who = providerName(provider);
  const [said, setSaid] = useState<Report | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const busy = useRef(false);
  const run = (what: string, make: () => Promise<Asks>) => {
    // One change at a time: a key pressed twice would ask again for a template that is on its way out.
    if (busy.current) return;
    busy.current = true;
    setSaid(null);
    hold(async () => {
      const { picked, says } = await make();
      await read(picked === undefined ? undefined : () => onPicked(picked));
      if (says !== undefined) setSaid({ text: says, failed: false });
      onDone();
    })
      .catch((err: unknown) => setSaid({ text: `Couldn't ${what}: ${errorText(err)}`, failed: true }))
      .finally(() => {
        busy.current = false;
      });
  };
  const keyIn = (to: ShelfRef, file: string) => templateKey({ ...to, file });
  /** Asks the session shown last for the template's surface, which shows that session. */
  const askLast = (template: PickedTemplate, last: LastSession) => {
    // Its source is read before it is sent: a second press meanwhile would ask the session twice.
    if (busy.current) return;
    busy.current = true;
    setSaid(null);
    // The message is with the session by then, so only the record of the use failed.
    const used = (at: TemplateRef) =>
      templates.used(at).catch((err: unknown) => {
        use.notice(`“${template.name}” was sent, but couldn't be marked as used: ${errorText(err)}`);
      });
    sendTemplate({ read: templates.read, used }, template, { cwd: last.cwd, wrote: "", send: last.open })
      .catch((err: unknown) => setSaid({ text: `Couldn't use “${template.name}”: ${errorText(err)}`, failed: true }))
      .finally(() => {
        busy.current = false;
      });
  };
  const actsOf = (row: Row): TemplateActs => {
    const template: PickedTemplate = { ...row.at, name: row.template.name };
    const { last } = use;
    // A file with a mistake starts no surface.
    const usable = row.template.problem === null;
    return {
      inNew: usable ? () => use.inNew(template) : null,
      inLast: usable && last ? { name: last.name, use: () => askLast(template, last) } : null,
      ...changesOf(row),
    };
  };
  const changesOf = (row: Row): Omit<TemplateActs, "inNew" | "inLast"> => ({
    edit: () =>
      run("open the template to change it", async () => {
        onEdit(await edit(row.at), row);
        return {};
      }),
    rename: () => {
      onPicked(row.key);
      setRenaming(row.key);
    },
    duplicate: () =>
      run("duplicate the template", async () => ({
        picked: keyIn(row.at, await templates.duplicate(row.at, `${row.template.name} copy`)),
      })),
    move: (to) => run("move the template", async () => ({ picked: keyIn(to, await templates.move(row.at, to)) })),
    remove: () =>
      run("delete the template", async () => {
        await templates.remove(row.at);
        return { says: `Moved “${row.template.name}” to the trash. Put it back from there to have it again.` };
      }),
    tell: (told) =>
      run(told ? `have ${who} told of the template` : `keep the template from ${who}`, async () => {
        await templates.tell(row.at, told);
        return {};
      }),
  });
  /** Your own shelf for a project's template; for one of your own, the projects whose kit MoonVane may read. */
  const targetsOf = (row: Row): Target[] =>
    row.at.shelf === "project"
      ? [{ name: "Yours", to: { shelf: "own" } }]
      : (shelves?.projects ?? [])
          .filter((p) => p.trusted)
          .map((p) => ({ name: folderName(p.folder), to: { shelf: "project", folder: p.folder } }));
  const moveTo = (row: Row, act: TemplateActs): (MenuAction | MenuSubmenu)[] => {
    const targets = targetsOf(row);
    const [only] = targets;
    if (!only) return [];
    if (targets.length === 1) return [{ label: `Move to ${only.name}`, onSelect: () => act.move(only.to) }];
    return [{ label: "Move to", groups: [targets.map((t) => ({ label: t.name, onSelect: () => act.move(t.to) }))] }];
  };
  const menuOf = (row: Row): RowMenu => {
    const act = actsOf(row);
    const { inNew, inLast } = act;
    return [
      [
        { label: "Use in a new session", keys: "↵", disabled: !inNew, onSelect: () => inNew?.() },
        ...(inLast ? [{ label: `Use in “${cut(inLast.name)}”`, keys: modKey(mac, "↵"), onSelect: inLast.use }] : []),
      ],
      [
        { label: "Edit", keys: chips("library.edit"), onSelect: act.edit },
        { label: "Rename", keys: chips("library.rename"), onSelect: act.rename },
        { label: "Duplicate", onSelect: act.duplicate },
        ...moveTo(row, act),
      ],
      [
        row.template.told
          ? { label: `Don't tell ${who} of it`, onSelect: () => act.tell(false) }
          : { label: `Tell ${who} of it in new sessions`, onSelect: () => act.tell(true) },
      ],
      [{ label: "Delete", keys: chips("library.delete"), destructive: true, onSelect: act.remove }],
    ];
  };
  const rename = (row: Row, name: string) =>
    hold(async () => {
      const file = await templates.rename(row.at, name);
      await read(() => onPicked(keyIn(row.at, file)));
    });
  return { said, renaming, setRenaming, actsOf, targetsOf, menuOf, rename };
}

const KIT_NAMES: Record<KitTab, string> = { macros: "Macros", tokens: "Tokens" };
const isKit = (tab: ShelfTab): tab is KitTab => tab === "macros" || tab === "tokens";

/**
 * The shelves' tabs with how many each has: All first, then your drafts while you have any, which are no templates yet,
 * then each shelf of templates, then the kits' macros and tokens.
 */
function tabsOf(groups: readonly Group[], drafts: number, shelves: Shelves | null) {
  const kits = (["macros", "tokens"] as const).flatMap((tab) => {
    const of = shelves ? kitGroups(shelves, tab) : [];
    return of.length > 0 ? [{ tab, label: `${KIT_NAMES[tab]} · ${of.reduce((n, g) => n + g.rows.length, 0)}` }] : [];
  });
  return [
    { tab: "all" as ShelfTab, label: `All · ${groups.reduce((n, g) => n + g.rows.length, 0)}` },
    ...(drafts > 0 ? [{ tab: "drafts" as ShelfTab, label: `Drafts · ${drafts}` }] : []),
    ...groups.map((g) => ({
      tab: g.tab,
      label: `${g.name} · ${g.rows.length}`,
      ...(g.at.shelf === "project" && { title: shortPath(g.at.folder) }),
    })),
    ...kits,
  ];
}

/** What shows under Macros or Tokens: the rows that match, and the one that is picked; nothing under another tab. */
function kitUnder(shelves: Shelves | null, shelf: ShelfTab, query: string, picked: string | null) {
  if (!shelves || !isKit(shelf)) return null;
  const groups = kitShown(kitGroups(shelves, shelf), query);
  const rows = groups.flatMap((g) => g.rows.map((row) => ({ row, folder: g.folder })));
  return { kind: shelf, groups, shown: rows.find(({ row }) => row.key === picked) ?? rows[0] };
}

/** Where the templates would be when there are none to show: not read yet, none kept, none found, or an empty shelf. */
function NoTemplates(props: {
  /** What the shelf holds, as one of them is called. */
  what: "template" | "draft" | "macro" | "token";
  read: boolean;
  failed: boolean;
  none: boolean;
  query: string;
  provider?: ProviderId | undefined;
  onClear: () => void;
}) {
  const { what, read, failed, none, query, provider, onClear } = props;
  if (!read) return failed ? null : <p className="kd-library-note">Reading your templates…</p>;
  if (none)
    return (
      <EmptyState
        scene="back"
        line={`No templates yet. New template makes one with ${providerName(provider)}, and Save as template, on a surface, keeps one here.`}
      />
    );
  if (!query) return <EmptyState scene="back" line="No templates on this shelf." />;
  return (
    <EmptyState scene="same" line={`No ${what} matches “${query}”.`}>
      <Button variant="secondary" kbd="Esc" onClick={onClear}>
        Clear the search
      </Button>
    </EmptyState>
  );
}

/** What the shelf under the picked tab holds: a kit's macros or tokens, or templates as a list or as pictures. */
function ShelfRows(props: {
  kit: ReturnType<typeof kitUnder>;
  groups: readonly Group[];
  mode: Mode;
  shown: Row | undefined;
  query: string;
  now: number;
  sources: ReadonlyMap<string, Source>;
  saysOf: (row: Row) => string | null;
  onPick: (row: Row) => void;
  onKitPick: (row: KitRow) => void;
  menuOf: (row: Row) => RowMenu;
  /** What stands in their place when there are none of them. */
  none: (what: "template" | "macro" | "token") => ReactNode;
}) {
  const { kit, groups, mode, shown, query, now, sources, saysOf, onPick, onKitPick, menuOf, none } = props;
  if (kit) {
    if (kit.groups.length === 0) return none(kit.kind === "macros" ? "macro" : "token");
    return <KitList kind={kit.kind} groups={kit.groups} shown={kit.shown?.row} onPick={onKitPick} />;
  }
  if (groups.length === 0) return none("template");
  if (mode === "list") return <TemplateList {...{ groups, shown, query, now, saysOf, onPick, menuOf }} />;
  return (
    <Pictures
      {...{ groups, shown, now, sources, saysOf, onPick, menuOf }}
      notes={(group) => <ShelfNotes group={group} />}
    />
  );
}

/** A line the view says over its templates: what went wrong, or what a change did. */
const Says = ({ text, failed }: Report) => (
  <p className={failed ? "kd-library-error" : "kd-library-note"} role={failed ? "alert" : "status"}>
    {text}
  </p>
);

/** Moving about in the Library: to the search and out of it, to the picked template, from shelf to shelf, and its width. */
function useMoves(view: RefObject<HTMLElement | null>) {
  const width = useWidth(view);
  const panel = usePanelSize("library", {
    usual: 480,
    min: PANEL_MIN,
    max: Math.max(PANEL_MIN, width - TEMPLATES_MIN),
  });
  const field = useRef<HTMLInputElement>(null);
  useFindField(field);
  const toList = () => {
    const picked = view.current?.querySelector<HTMLElement>(`${TEMPLATES} [data-view-focus]`);
    picked?.focus();
    return !!picked;
  };
  // Goes to the picked template once what a key asked for is drawn: the one that had the focus may be gone.
  const [asked, setAsked] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each ask goes to the template that is picked by then.
  useEffect(() => {
    if (asked > 0) toList();
  }, [asked]);
  return { panel, field, toList, toPicked: () => setAsked((n) => n + 1) };
}

/** What the Library shows where you are in it: the shelf, its rows, and what stands whole in the panel beside them. */
function shownAt(
  shelves: Shelves | null,
  groups: readonly Group[],
  tabs: readonly { tab: ShelfTab }[],
  at: LibraryAt,
  mode: Mode,
  kitPicked: string | null,
) {
  // All when the chosen shelf has nothing left.
  const shelf = tabs.some((t) => t.tab === at.shelf) ? at.shelf : "all";
  const shownIn = shelf === "drafts" ? [] : shownGroups(groups, shelf, at.query);
  const rows = shownIn.flatMap((g) => g.rows);
  const shown = rows.find((r) => r.key === at.picked) ?? rows[0];
  const kit = kitUnder(shelves, shelf, at.query, kitPicked);
  const macro = kit?.kind === "macros" ? kit.shown : undefined;
  // A list shows only the picked one's surface; one with a mistake has none to draw.
  const drawn = (mode === "pictures" ? rows : rows.filter((r) => r === shown)).filter((r) => !r.template.problem);
  const beside = shown !== undefined || macro !== undefined;
  return { shelf, shownIn, rows, shown, kit, macro, showAs: kit ? null : mode, drawn, beside };
}

/** What the Library shows of your drafts: those that match, on their shelf, and the one picked or made. */
function draftsAt(drafts: readonly TemplateDraft[], shelf: ShelfTab, at: LibraryAt, mode: Mode) {
  const on = shelf === "drafts";
  const rows = on
    ? draftsShown(
        drafts.filter((d) => !isBlank(d)),
        at.query,
      )
    : [];
  const shown = rows.find((d) => d.id === at.picked) ?? rows[0];
  const made = drafts.find((d) => d.id === at.making?.draft);
  // The one you make is read also with nothing drawn: you may have emptied its source.
  const drawn = made ? [made] : (mode === "pictures" ? rows : rows.filter((d) => d === shown)).filter((d) => d.drawn);
  // The changes to templates, by the template's key: its row says that one waits.
  const changes = new Map(drafts.flatMap((d) => (d.of && !isBlank(d) ? [[templateKey(d.of), d] as const] : [])));
  const saysOf = ({ key, template }: Row) => (changes.has(key) ? "A change waits in Drafts" : template.when);
  return { on, rows, shown, made, drawn, changes, saysOf };
}

/** What can be done to the change that waits for the template on `row`; null while none does. */
function waitsOn(
  row: Row | undefined,
  changes: ReadonlyMap<string, TemplateDraft>,
  actsOf: (draft: TemplateDraft) => DraftActs,
): DraftActs | null {
  const draft = row && changes.get(row.key);
  return draft ? actsOf(draft) : null;
}

type LibraryProps = {
  templates: TemplatesBridge;
  mac: boolean;
  now: number;
  at: LibraryAt;
  onAt: (change: (was: LibraryAt) => LibraryAt) => void;
  /** Opens Settings, where the rules for what Claude is told of are. */
  onSettings: () => void;
  use: UseIn;
  maker: Maker;
};

/** Whether there is no template on any shelf, nor a word about one that can't be read. */
const hasNone = (groups: readonly Group[]) =>
  groups.every((g) => g.rows.length === 0 && !g.untrusted && g.problems.length === 0);

/** The shelf you are at: its templates or drafts, with the picked one whole beside them. */
function ShelfView(
  props: LibraryProps & {
    view: RefObject<HTMLElement | null>;
    shelves: Shelves | null;
    read: (beforeSet?: () => void) => Promise<void>;
    hold: <T>(run: () => Promise<T>) => Promise<T>;
    /** Why the templates, or the drafts, couldn't be read. */
    errors: readonly (string | null)[];
    groups: readonly Group[];
    tabs: readonly { tab: ShelfTab }[];
    where: ReturnType<typeof shownAt>;
    mine: ReturnType<typeof draftsAt>;
    /** Something is whole beside the shelf. */
    beside: boolean;
    drew: ReadonlyMap<string, Drew>;
    draftActs: ReturnType<typeof useDraftActs>;
    mode: Mode;
    onMode: (to: Mode) => void;
    onShelf: (to: ShelfTab) => void;
    onEdit: (draft: string, row: Row) => void;
    onPicked: (picked: string) => void;
    onKitPicked: (key: string) => void;
    onClear: () => void;
    find: () => void;
    toPicked: () => void;
    divider: ReactNode;
  },
) {
  const { view, templates, mac, now, at, use, maker, onSettings, shelves, read, hold, groups, tabs, where, mine } =
    props;
  const { beside, drew, draftActs, mode, onMode, onShelf, onPicked, onEdit, onKitPicked, onClear } = props;
  const { find, toPicked, divider } = props;
  const { query } = at;
  const chips = useKeys(mac);
  const { shelf, shownIn, rows, shown, kit, macro, showAs, drawn } = where;
  const sources = useSources(templates, drawn);
  const acts = useTemplateActs({
    ...{ templates, shelves, read, hold, chips, mac, use, onEdit, onPicked },
    provider: maker.defaultProvider,
    edit: (at) => maker.drafts.edit(at),
    onDone: toPicked,
  });
  const act = shown ? acts.actsOf(shown) : null;
  const waits = waitsOn(shown, mine.changes, draftActs.actsOf);
  const draftAct = mine.shown ? draftActs.actsOf(mine.shown) : null;
  const errors = props.errors.filter((text) => text !== null);

  useViewKeys(view, {
    find,
    view:
      showAs &&
      (() => {
        onMode(showAs === "list" ? "pictures" : "list");
        toPicked();
      }),
    ...keysOf(act, waits, draftAct),
    clear: query ? onClear : null,
    step: (e) => {
      const all = tabs.map((t) => t.tab);
      if (all.length > 1 && stepTabs(e, all, shelf, onShelf)) toPicked();
    },
  });

  const renamed = rows.find((r) => r.key === acts.renaming);
  return (
    <>
      <div className="kd-library-main" data-alone={!beside || undefined} data-drafts={mine.on || undefined}>
        {errors.map((text) => (
          <Says key={text} text={text} failed />
        ))}
        {acts.said && <Says {...acts.said} />}
        {draftActs.said && <Says {...draftActs.said} />}
        {mine.rows.length > 0 ? (
          <DraftShelf
            {...{ mode, query, now, mac }}
            drafts={mine.rows}
            shown={mine.shown}
            drawn={drew}
            onPick={(draft) => onPicked(draft.id)}
            actsOf={draftActs.actsOf}
          />
        ) : (
          <ShelfRows
            {...{ kit, mode, shown, query, now, sources }}
            menuOf={acts.menuOf}
            saysOf={mine.saysOf}
            groups={shownIn}
            onPick={(row) => onPicked(row.key)}
            onKitPick={(row) => onKitPicked(row.key)}
            none={(what) => (
              <NoTemplates
                what={mine.on ? "draft" : what}
                read={shelves !== null}
                failed={errors.length > 0}
                none={!kit && !mine.on && hasNone(groups)}
                query={query.trim()}
                provider={maker.defaultProvider}
                onClear={onClear}
              />
            )}
          />
        )}
      </div>
      {beside && divider}
      {macro && <MacroPanel key={macro.row.key} row={macro.row} folder={macro.folder} />}
      {mine.shown && (
        <DraftPanel
          key={mine.shown.id}
          {...{ now, mac, maker }}
          draft={mine.shown}
          drew={drew.get(mine.shown.id)}
          acts={draftActs}
        />
      )}
      {shown && act && (
        <TemplatePanel
          key={shown.key}
          row={shown}
          source={sources.get(shown.key)}
          now={now}
          mac={mac}
          targets={acts.targetsOf(shown)}
          act={act}
          waits={waits}
          provider={maker.defaultProvider}
          onSettings={onSettings}
        />
      )}
      <KeysFooter
        className="kd-library-foot"
        hints={hintsOf(
          act !== null || draftAct !== null,
          showAs,
          tabs.length > 1,
          usesOf(act, draftAct, chips, mac),
          chips,
        )}
      />
      {renamed && (
        <RenameTemplate
          name={renamed.template.name}
          rename={(name) => acts.rename(renamed, name)}
          onClose={() => acts.setRenaming(null)}
        />
      )}
    </>
  );
}

/** The view for making a template, in the shelves' place: a new one, or `draft`. */
function MakingView(props: {
  view: RefObject<HTMLElement | null>;
  maker: Maker;
  startFrom: StartSources;
  mac: boolean;
  draft: TemplateDraft | undefined;
  drew: ReadonlyMap<string, Drew>;
  divider: ReactNode;
  find: () => void;
  onDraft: (id: string) => void;
  onLeave: () => void;
  onSaved: (said: string) => void;
}) {
  const { view, maker, startFrom, mac, draft, drew, divider, find, onDraft, onLeave, onSaved } = props;
  // Why the talk of a new draft didn't begin, for the view on that draft to say.
  const [failed, setFailed] = useState<string | null>(null);
  const nothing = {
    view: null,
    edit: null,
    rename: null,
    remove: null,
    inNew: null,
    inLast: null,
    save: null,
    clear: null,
  };
  useViewKeys(view, { ...nothing, find, step: null });
  if (!draft)
    return (
      <NewTemplate
        {...{ maker, startFrom, mac, divider, onLeave }}
        onDraft={(id, why) => {
          setFailed(why);
          onDraft(id);
        }}
      />
    );
  return (
    <MakeTemplate
      key={draft.id}
      {...{ maker, startFrom, draft, mac, divider, failed, onLeave, onSaved }}
      drew={drew.get(draft.id)}
    />
  );
}

/**
 * The Library (plan LB5): every template on your shelves, found by its name and by what it is for, and the ones you are
 * still making. The files stay the truth: each change here is one main makes to a file, and the list is read again when
 * a shelf's files change.
 */
export function LibraryView(props: LibraryProps) {
  const { templates, mac, at, onAt, maker } = props;
  const chips = useKeys(mac);
  const { shelves, error, read, hold } = useShelves(templates);
  const { drafts, error: draftsError } = useDrafts(maker.drafts);
  const [mode, setMode] = useMode();
  const groups = useMemo(() => (shelves ? groupsOf(shelves) : []), [shelves]);
  const count = drafts?.filter((d) => !isBlank(d)).length ?? 0;
  const tabs = useMemo(() => tabsOf(groups, count, shelves), [groups, count, shelves]);
  const { query, making } = at;
  // The macro or token picked last, apart from the template, which is still picked when you come back to it.
  const [kitPicked, setKitPicked] = useState<string | null>(null);
  const where = shownAt(shelves, groups, tabs, at, mode, kitPicked);
  const mine = draftsAt(drafts ?? [], where.shelf, at, mode);
  const drew = useDrawn(maker.drafts, mine.drawn);
  // A draft that was saved or deleted since has nothing to go on with.
  const makes = making !== null && (making.draft === null || mine.made !== undefined);

  const view = useRef<HTMLElement>(null);
  const { panel, field, toList, toPicked } = useMoves(view);
  const onPicked = (picked: string) => onAt((was) => (was.picked === picked ? was : { ...was, picked }));
  // Both show the shelves again: what you were making is kept in Drafts.
  const search = (to: string) => onAt((was) => ({ ...was, query: to, making: null }));
  const onShelf = (to: ShelfTab) =>
    onAt((was) => {
      const picked = (to === "drafts" && was.making?.draft) || was.picked;
      return { ...was, shelf: to, picked, making: null };
    });
  const clear = () => {
    search("");
    toPicked();
  };
  const find = () => {
    field.current?.focus();
    field.current?.select();
  };
  const make = (draft: string | null) =>
    onAt((was) => ({ shelf: "drafts", query: "", picked: draft ?? was.picked, making: { draft } }));
  /** Opens the draft that changes the template on `row`; leaving it goes back to that row. */
  const onEdit = (draft: string, { key }: Row) =>
    onAt(({ shelf, query }) => ({
      ...{ shelf: "drafts", query: "", picked: key },
      making: { draft, back: { shelf, query, picked: key } },
    }));
  const leave = () => {
    onAt((was) => ({ ...was, ...was.making?.back, making: null }));
    toPicked();
  };
  const draftActs = useDraftActs({
    maker,
    onView: (draft) => make(draft.id),
    onPick: (draft) => onPicked(draft.id),
    onDone: toPicked,
  });

  const divider = (
    <Divider {...panel} className="kd-library-divider" what="template panel" dir="row" side="after" step={16} />
  );
  return (
    <section
      ref={view}
      className="kd-library"
      aria-label="Library"
      style={{ "--library-panel": `${panel.value}px` } as CSSProperties}
    >
      <Head
        {...{ field, tabs, onShelf, query, toList, chips }}
        shelf={where.shelf}
        onNew={makes ? null : () => make(null)}
        mode={makes ? null : where.showAs}
        onMode={setMode}
        onQuery={search}
      />
      {makes ? (
        <MakingView
          {...{ view, maker, mac, drew, divider, find }}
          startFrom={{ templates, shelves, lastSessionName: props.use.last?.name ?? null }}
          draft={mine.made}
          onDraft={make}
          onLeave={leave}
          onSaved={(text) => {
            draftActs.onSaved(text);
            leave();
          }}
        />
      ) : (
        <ShelfView
          {...props}
          {...{ view, shelves, read, hold, groups, tabs, where, mine, drew, draftActs, mode, divider, find, toPicked }}
          {...{ onShelf, onPicked, onEdit }}
          beside={where.beside || mine.shown !== undefined}
          errors={[error, draftsError]}
          onMode={setMode}
          onKitPicked={setKitPicked}
          onClear={clear}
        />
      )}
    </section>
  );
}

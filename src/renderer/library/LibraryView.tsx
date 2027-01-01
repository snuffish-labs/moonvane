// The Library (plan LB5; boards LB-library-list and LB-library-pictures): the surface templates of your projects and
// your own, as a list or as pictures, with the picked one whole in the panel at the right.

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
import type { ShelfRef, Shelves, TemplateRef } from "../../shared/templates.js";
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
import { type PickedTemplate, sendTemplate } from "../parts/use-template.js";
import { stepTabs } from "../tabs.js";
import { folderName, shortPath } from "../window/sessions.js";
import { EditTemplate } from "./Editor.js";
import { KitList, MacroPanel } from "./Kit.js";
import "./library.css";
import { Pictures } from "./Pictures.js";
import { type KitTab, type LibraryAt, type ShelfTab, type TemplateEdit, templateKey } from "./place.js";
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
  const read = useCallback(
    () =>
      templates.list().then(
        (all) => {
          setShelves(all);
          setError(null);
        },
        (err: unknown) => setError(`Couldn't read the templates: ${errorText(err)}`),
      ),
    [templates],
  );
  useEffect(() => {
    void read();
    return templates.onChange(() => void read());
  }, [templates, read]);
  return { shelves, error, read };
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
  onPick: (row: Row) => void;
  menuOf: (row: Row) => RowMenu;
}) {
  const { groups, shown, query, now, onPick, menuOf } = props;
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
            const { name, when, used, problem } = row.template;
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
                cells={[problem ? problemText(problem) : (when ?? undefined), usedCell(used, now)]}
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
  /** Null under Macros and Tokens, which are lists alone. */
  mode: Mode | null;
  onMode: (to: Mode) => void;
  query: string;
  onQuery: (q: string) => void;
  toList: () => boolean;
  chips: Chips;
}) {
  const { field, tabs, shelf, onShelf, mode, onMode, query, onQuery, toList, chips } = props;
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
              <Radio value={t.tab} className="kd-sr-only" />
              {t.label}
            </label>
          ))}
        </RadioGroup>
        <Kbd keys="⇥" />
      </div>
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
  rename: (() => void) | null;
  remove: (() => void) | null;
  edit: (() => void) | null;
  /** Use the picked template in a new session, and in the one shown last; null where that can't be. */
  inNew: (() => void) | null;
  inLast: (() => void) | null;
  /** Empties the search; null while it is empty. */
  clear: (() => void) | null;
  /** Shows the shelf before or after, for ⇥. */
  step: (e: globalThis.KeyboardEvent) => void;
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
  if (isKey(e, "library.rename")) return acts.rename;
  if (isKey(e, "library.edit")) return acts.edit;
  if (isKey(e, "library.delete")) return acts.remove;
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
  if (e.key === "Tab") return e.target instanceof Element && e.target.closest(PANEL) ? null : () => acts.step(e);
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

/** What the keys do to the picked template: nothing while none is picked. */
const keysOf = (act: TemplateActs | null): Pick<ViewActs, "rename" | "remove" | "edit" | "inNew" | "inLast"> => ({
  rename: act?.rename ?? null,
  edit: act?.edit ?? null,
  remove: act?.remove ?? null,
  inNew: act?.inNew ?? null,
  inLast: act?.inLast?.use ?? null,
});

/** The keys that use the picked template, for what it can be used in. */
const usesOf = (act: TemplateActs | null, mac: boolean): KeyHint[] => [
  ...(act?.inNew ? [[["↵"], "use in a new session"] as const] : []),
  ...(act?.inLast ? [[[modKey(mac, "↵")], "use in the last session"] as const] : []),
];

/** The keys that act where you are, for the view's foot. */
function hintsOf(
  row: Row | undefined,
  mode: Mode | null,
  shelves: boolean,
  chips: Chips,
  use: readonly KeyHint[],
): KeyHint[] {
  const find: KeyHint = [[chips("library.find")], "find"];
  const step: KeyHint[] = shelves ? [[["⇥"], "switch shelf"]] : [];
  // Macros and tokens are a list, with nothing to do to them here.
  if (mode === null) return [[["J", "K"], "next, previous"], find, ...step];
  if (!row) return [find, ...step];
  const move: KeyHint[] =
    mode === "list"
      ? [
          [["J", "K"], "next, previous"],
          [["L", "H"], "to the panel, back"],
        ]
      : [[["H", "J", "K", "L"], "move"]];
  const change: KeyHint[] = [
    [[chips("library.edit")], "edit"],
    [[chips("library.rename")], "rename"],
  ];
  return [...move, ...use, ...change, find, ...step];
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
  read: () => Promise<void>;
  chips: Chips;
  mac: boolean;
  use: UseIn;
  onEdit: (to: TemplateEdit) => void;
  onPicked: (key: string) => void;
  onDone: () => void;
}) {
  const { templates, shelves, read, chips, mac, use, onEdit, onPicked, onDone } = given;
  const [said, setSaid] = useState<Report | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const busy = useRef(false);
  const run = (what: string, make: () => Promise<Asks>) => {
    // One change at a time: a key pressed twice would ask again for a template that is on its way out.
    if (busy.current) return;
    busy.current = true;
    setSaid(null);
    make()
      .then(async ({ picked, says }) => {
        await read();
        if (picked !== undefined) onPicked(picked);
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
    edit: () => onEdit({ at: row.at, name: row.template.name, source: null }),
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
      run(told ? "have Claude told of the template" : "keep the template from Claude", async () => {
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
          ? { label: "Don't tell Claude of it", onSelect: () => act.tell(false) }
          : { label: "Tell Claude of it in new sessions", onSelect: () => act.tell(true) },
      ],
      [{ label: "Delete", keys: chips("library.delete"), destructive: true, onSelect: act.remove }],
    ];
  };
  const rename = async (row: Row, name: string) => {
    const file = await templates.rename(row.at, name);
    await read();
    onPicked(keyIn(row.at, file));
  };
  return { said, renaming, setRenaming, actsOf, targetsOf, menuOf, rename };
}

const KIT_NAMES: Record<KitTab, string> = { macros: "Macros", tokens: "Tokens" };
const isKit = (tab: ShelfTab): tab is KitTab => tab === "macros" || tab === "tokens";

/** The shelves' tabs with how many each has: All first, then each shelf of templates, then the kits' macros and tokens. */
function tabsOf(groups: readonly Group[], shelves: Shelves | null) {
  const kits = (["macros", "tokens"] as const).flatMap((tab) => {
    const of = shelves ? kitGroups(shelves, tab) : [];
    return of.length > 0 ? [{ tab, label: `${KIT_NAMES[tab]} · ${of.reduce((n, g) => n + g.rows.length, 0)}` }] : [];
  });
  return [
    { tab: "all" as ShelfTab, label: `All · ${groups.reduce((n, g) => n + g.rows.length, 0)}` },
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
  what: "template" | "macro" | "token";
  read: boolean;
  failed: boolean;
  none: boolean;
  query: string;
  onClear: () => void;
}) {
  const { what, read, failed, none, query, onClear } = props;
  if (!read) return failed ? null : <p className="kd-library-note">Reading your templates…</p>;
  if (none) return <EmptyState scene="back" line="No templates yet. Save as template, on a surface, keeps one here." />;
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
  onPick: (row: Row) => void;
  onKitPick: (row: KitRow) => void;
  menuOf: (row: Row) => RowMenu;
  /** What stands in their place when there are none of them. */
  none: (what: "template" | "macro" | "token") => ReactNode;
}) {
  const { kit, groups, mode, shown, query, now, sources, onPick, onKitPick, menuOf, none } = props;
  if (kit) {
    if (kit.groups.length === 0) return none(kit.kind === "macros" ? "macro" : "token");
    return <KitList kind={kit.kind} groups={kit.groups} shown={kit.shown?.row} onPick={onKitPick} />;
  }
  if (groups.length === 0) return none("template");
  if (mode === "list") return <TemplateList {...{ groups, shown, query, now, onPick, menuOf }} />;
  return (
    <Pictures {...{ groups, shown, now, sources, onPick, menuOf }} notes={(group) => <ShelfNotes group={group} />} />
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
  const shownIn = shownGroups(groups, shelf, at.query);
  const rows = shownIn.flatMap((g) => g.rows);
  const shown = rows.find((r) => r.key === at.picked) ?? rows[0];
  const kit = kitUnder(shelves, shelf, at.query, kitPicked);
  const macro = kit?.kind === "macros" ? kit.shown : undefined;
  // A list shows only the picked one's surface; one with a mistake has none to draw.
  const drawn = (mode === "pictures" ? rows : rows.filter((r) => r === shown)).filter((r) => !r.template.problem);
  const beside = shown !== undefined || macro !== undefined;
  return { shelf, shownIn, rows, shown, kit, macro, showAs: kit ? null : mode, drawn, beside };
}

/**
 * The Library (plan LB5): every template on your shelves, found by its name and by what it is for. The files stay the
 * truth: each change here is one main makes to a file, and the list is read again when a shelf's files change.
 */
type ShelvesProps = {
  templates: TemplatesBridge;
  mac: boolean;
  now: number;
  at: LibraryAt;
  onAt: (change: (was: LibraryAt) => LibraryAt) => void;
  /** Opens Settings, where the rules for what Claude is told of are. */
  onSettings: () => void;
  use: UseIn;
  /** Opens a template's source in the editor, or with null closes it. */
  onEdit: (to: TemplateEdit | null) => void;
};

/** The Library: its shelves, or the editor while a template's source is being changed. */
export function LibraryView({ edit, ...props }: ShelvesProps & { edit: TemplateEdit | null }) {
  const [edited, setEdited] = useState(false);
  if (edit && !edited) setEdited(true);
  if (edit) return <EditTemplate templates={props.templates} mac={props.mac} edit={edit} onEdit={props.onEdit} />;
  return <ShelvesView {...props} back={edited} />;
}

/** `back` from the editor, the keys go on from the template that was edited. */
function ShelvesView(props: ShelvesProps & { back: boolean }) {
  const { templates, mac, now, at, onAt, onSettings, use, onEdit } = props;
  const chips = useKeys(mac);
  const { shelves, error, read } = useShelves(templates);
  const [mode, setMode] = useMode();
  const groups = useMemo(() => (shelves ? groupsOf(shelves) : []), [shelves]);
  const tabs = useMemo(() => tabsOf(groups, shelves), [groups, shelves]);
  const { query } = at;
  // The macro or token picked last, apart from the template, which is still picked when you come back to it.
  const [kitPicked, setKitPicked] = useState<string | null>(null);
  const where = shownAt(shelves, groups, tabs, at, mode, kitPicked);
  const { shelf, shownIn, rows, shown, kit, macro, showAs, drawn, beside } = where;
  const sources = useSources(templates, drawn);

  const view = useRef<HTMLElement>(null);
  const { panel, field, toList, toPicked } = useMoves(view);
  const listed = shelves !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the shelves are read again.
  useEffect(() => {
    if (props.back && listed) toPicked();
  }, [props.back, listed]);
  const onPicked = (picked: string) => onAt((was) => (was.picked === picked ? was : { ...was, picked }));
  const pick = (row: Row) => onPicked(row.key);
  const search = (to: string) => onAt((was) => ({ ...was, query: to }));
  const onShelf = (to: ShelfTab) => onAt((was) => ({ ...was, shelf: to }));
  const clear = () => {
    search("");
    toPicked();
  };
  const acts = useTemplateActs({ templates, shelves, read, chips, mac, use, onEdit, onPicked, onDone: toPicked });
  const { actsOf, menuOf } = acts;
  const act = shown ? actsOf(shown) : null;

  useViewKeys(view, {
    find: () => {
      field.current?.focus();
      field.current?.select();
    },
    view:
      showAs &&
      (() => {
        setMode(showAs === "list" ? "pictures" : "list");
        toPicked();
      }),
    ...keysOf(act),
    clear: query ? clear : null,
    step: (e) => {
      const all = tabs.map((t) => t.tab);
      if (all.length > 1 && stepTabs(e, all, shelf, onShelf)) toPicked();
    },
  });

  const renamed = rows.find((r) => r.key === acts.renaming);
  const none = groups.every((g) => g.rows.length === 0 && !g.untrusted && g.problems.length === 0);
  return (
    <section
      ref={view}
      className="kd-library"
      aria-label="Library"
      style={{ "--library-panel": `${panel.value}px` } as CSSProperties}
    >
      <Head
        {...{ field, tabs, shelf, onShelf, query, toList, chips }}
        mode={showAs}
        onMode={setMode}
        onQuery={search}
      />
      <div className="kd-library-main" data-alone={!beside || undefined}>
        {error && <Says text={error} failed />}
        {acts.said && <Says {...acts.said} />}
        <ShelfRows
          {...{ kit, mode, shown, query, now, sources, menuOf }}
          groups={shownIn}
          onPick={pick}
          onKitPick={(row) => setKitPicked(row.key)}
          none={(what) => (
            <NoTemplates
              what={what}
              read={shelves !== null}
              failed={error !== null}
              none={none && !kit}
              query={query.trim()}
              onClear={clear}
            />
          )}
        />
      </div>
      {beside && (
        <Divider {...panel} className="kd-library-divider" what="template panel" dir="row" side="after" step={16} />
      )}
      {macro && <MacroPanel key={macro.row.key} row={macro.row} folder={macro.folder} />}
      {shown && act && (
        <TemplatePanel
          key={shown.key}
          row={shown}
          source={sources.get(shown.key)}
          now={now}
          mac={mac}
          targets={acts.targetsOf(shown)}
          act={act}
          onSettings={onSettings}
        />
      )}
      <KeysFooter
        className="kd-library-foot"
        hints={hintsOf(shown, showAs, tabs.length > 1, chips, usesOf(act, mac))}
      />
      {renamed && (
        <RenameTemplate
          name={renamed.template.name}
          rename={(name) => acts.rename(renamed, name)}
          onClose={() => acts.setRenaming(null)}
        />
      )}
    </section>
  );
}

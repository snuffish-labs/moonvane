// Start from a surface (plan LB13, direction A picked 2027-01-01, issue 2951): a searchable list over the button
// showing the last session's surfaces, recent surfaces from other live sessions, and trusted templates, with a live
// preview in the picture's half.

import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { TemplatesBridge } from "../../../shared/ipc.js";
import type { Shelves, TemplateRef } from "../../../shared/templates.js";
import { errorText } from "../../error-text.js";
import type { LiveSurfaceSource, SessionViews } from "../../session/session-views.js";
import { folderName } from "../../window/sessions.js";
import { Drawn } from "../Drawn.js";
import { macrosOf } from "../shelves.js";

const EMPTY_MACROS = macrosOf(null);

/** Where Start from a surface reads templates and knows which session was last. */
export type StartSources = {
  templates: Pick<TemplatesBridge, "read">;
  shelves: Shelves | null;
  lastSessionName: string | null;
};

/** What the right-hand picture half shows while an item in the list is highlighted. */
export type StartPreview = {
  title: string;
  dsl: string | null;
  error: string | null;
};

type Choice =
  | { kind: "surface"; key: string; group: string; title: string; meta: string; dsl: string }
  | { kind: "template"; key: string; group: string; title: string; meta: string; when: string; at: TemplateRef };

const plain = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

function surfaceChoices(surfaces: readonly LiveSurfaceSource[], lastSessionName: string | null): Choice[] {
  const lastTitle = lastSessionName ?? surfaces[0]?.sessionTitle ?? null;
  const last = surfaces.filter((s) => lastTitle !== null && s.sessionTitle === lastTitle);
  const recent = surfaces.filter((s) => lastTitle === null || s.sessionTitle !== lastTitle);
  return [
    ...last.map(
      (s): Choice => ({
        kind: "surface",
        key: `surface:${s.sessionId}:${s.surfaceId}`,
        group: `Last session · ${s.sessionTitle}`,
        title: s.title,
        meta: folderName(s.cwd),
        dsl: s.dsl,
      }),
    ),
    ...recent.map(
      (s): Choice => ({
        kind: "surface",
        key: `surface:${s.sessionId}:${s.surfaceId}`,
        group: "Recent surfaces",
        title: s.title,
        meta: s.sessionTitle,
        dsl: s.dsl,
      }),
    ),
  ];
}

function templateChoices(shelves: Shelves | null): Choice[] {
  if (!shelves) return [];
  // Only trusted project folders are listed; untrusted kits are never offered or read.
  const projects = shelves.projects
    .filter((p) => p.trusted)
    .flatMap((p) =>
      p.templates
        .filter((t) => t.problem === null)
        .map(
          (t): Choice => ({
            kind: "template",
            key: `project:${p.folder}:${t.file}`,
            group: "Templates",
            title: t.name,
            meta: folderName(p.folder),
            when: t.when ?? "",
            at: { shelf: "project", folder: p.folder, file: t.file },
          }),
        ),
    );
  const own = shelves.own
    .filter((t) => t.problem === null)
    .map(
      (t): Choice => ({
        kind: "template",
        key: `own:${t.file}`,
        group: "Templates",
        title: t.name,
        meta: "Yours",
        when: t.when ?? "",
        at: { shelf: "own", file: t.file },
      }),
    );
  return [...projects, ...own];
}

/** Groups a flat list of choices by their group heading, keeping insertion order. */
function grouped(choices: readonly Choice[]): { name: string; items: Choice[] }[] {
  const map = new Map<string, Choice[]>();
  for (const c of choices) {
    const list = map.get(c.group) ?? [];
    list.push(c);
    map.set(c.group, list);
  }
  return [...map.entries()].map(([name, items]) => ({ name, items }));
}

function stepChoice(shown: readonly Choice[], highlighted: Choice | null, step: number): string | null {
  if (shown.length === 0) return null;
  const idx = highlighted ? shown.indexOf(highlighted) : -1;
  return shown[(idx + step + shown.length) % shown.length]?.key ?? null;
}

/** Button at the foot of Make a template that opens a searchable list over itself and previews on the right. */
export function StartFromButton(props: {
  views: SessionViews;
  sources: StartSources;
  hasDrawing: boolean;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onPreview: (preview: StartPreview | null) => void;
  onPick: (picked: { title: string; dsl: string }) => void;
  onError: (why: string) => void;
}) {
  const { views, sources, hasDrawing, disabled = false, onPreview, onPick, onError } = props;
  const [localOpen, setLocalOpen] = useState(false);
  const open = props.open ?? localOpen;
  const setOpen = (next: boolean) => {
    setLocalOpen(next);
    props.onOpenChange?.(next);
  };
  const [query, setQuery] = useState("");
  const [atKey, setAtKey] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const cache = useRef(new Map<string, string>());
  const input = useRef<HTMLInputElement>(null);

  // Subscribe so newly opened surfaces appear while the view is open.
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const all = useMemo(() => {
    if (!open || sessions.length < 0) return [];
    return [...surfaceChoices(views.liveSurfaces(), sources.lastSessionName), ...templateChoices(sources.shelves)];
  }, [open, sessions, views, sources.shelves, sources.lastSessionName]);
  const shown = useMemo(() => {
    const q = plain(query);
    if (!q) return all;
    return all.filter((c) => plain(`${c.title} ${c.meta} ${c.kind === "template" ? c.when : ""}`).includes(q));
  }, [all, query]);
  const highlighted = shown.find((c) => c.key === atKey) ?? shown[0] ?? null;

  useEffect(() => {
    if (!open) {
      setQuery("");
      setAtKey(null);
      onPreview(null);
      return;
    }
    input.current?.focus();
  }, [open, onPreview]);

  // Live preview of the highlighted item in the picture's half.
  const previewKey = open ? (highlighted?.key ?? null) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: previewKey uniquely identifies the highlighted choice.
  useEffect(() => {
    if (!open || !highlighted) {
      onPreview(null);
      return;
    }
    if (highlighted.kind === "surface") {
      onPreview({ title: highlighted.title, dsl: highlighted.dsl, error: null });
      return;
    }
    const cached = cache.current.get(highlighted.key);
    if (cached !== undefined) {
      onPreview({ title: highlighted.title, dsl: cached, error: null });
      return;
    }
    let cancelled = false;
    onPreview({ title: highlighted.title, dsl: null, error: null });
    sources.templates.read(highlighted.at, true).then(
      (dsl) => {
        cache.current.set(highlighted.key, dsl);
        if (!cancelled) onPreview({ title: highlighted.title, dsl, error: null });
      },
      (err: unknown) => {
        if (!cancelled) onPreview({ title: highlighted.title, dsl: null, error: errorText(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [previewKey, sources.templates, onPreview]);

  const pick = async (choice: Choice) => {
    if (picking) return;
    setPicking(true);
    try {
      const dsl =
        choice.kind === "surface"
          ? choice.dsl
          : (cache.current.get(choice.key) ?? (await sources.templates.read(choice.at, true)));
      cache.current.set(choice.key, dsl);
      setOpen(false);
      onPreview(null);
      onPick({ title: choice.title, dsl });
    } catch (err: unknown) {
      onError(`Couldn't start from “${choice.title}”: ${errorText(err)}`);
    } finally {
      setPicking(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step !== 0) {
      e.preventDefault();
      const next = stepChoice(shown, highlighted, step);
      if (next !== null) setAtKey(next);
      return;
    }
    if (e.key === "Enter" && highlighted) {
      e.preventDefault();
      void pick(highlighted);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  const sections = useMemo(() => grouped(shown), [shown]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="kd-button"
        data-variant={open ? "secondary" : "quiet"}
        data-open={open || undefined}
        disabled={disabled}
      >
        Start from a surface
      </PopoverTrigger>
      <PopoverContent className="kd-make-start-pop" side="top" align="start" sideOffset={8}>
        <input
          ref={input}
          type="search"
          className="kd-make-start-find"
          aria-label="Search surfaces and templates"
          placeholder="Search surfaces and templates…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKey}
        />
        <div className="kd-make-start-list" role="listbox" aria-label="Surfaces and templates">
          {sections.length === 0 ? (
            <p className="kd-library-note">
              {query.trim() === "" ? "No surfaces or templates yet." : `Nothing matches “${query.trim()}”.`}
            </p>
          ) : (
            sections.map((section) => (
              <div key={section.name} className="kd-make-start-group">
                <span className="kd-library-panel-head">{section.name}</span>
                {section.items.map((item) => {
                  const active = highlighted?.key === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className="kd-make-start-row"
                      data-active={active || undefined}
                      onMouseEnter={() => setAtKey(item.key)}
                      onClick={() => void pick(item)}
                    >
                      <span className="kd-make-start-name">{item.title}</span>
                      <span className="kd-make-start-meta">{active ? "previewing →" : item.meta}</span>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
        {hasDrawing && (
          <p className="kd-make-start-foot">
            Replaces what is drawn · <strong>Put mine back</strong> restores yours
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Live preview in the picture's half while browsing Start from a surface. */
export function PreviewStart({ preview }: { preview: StartPreview }) {
  return (
    <>
      <div className="kd-library-waits kd-make-preview-bar" role="status">
        <p>
          <strong>Previewing “{preview.title}”</strong> — press Enter to use it, or Esc to keep yours.
        </p>
      </div>
      {preview.error ? (
        <p className="kd-library-error" role="alert">
          Couldn't preview “{preview.title}”: {preview.error}
        </p>
      ) : preview.dsl === null ? (
        <p className="kd-library-note">Reading “{preview.title}”…</p>
      ) : (
        <Drawn source={preview.dsl} macros={EMPTY_MACROS} />
      )}
    </>
  );
}

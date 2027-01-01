// Save as template (plan LB4, board LB-save): a sheet over the button asks for the template's name, when to use it and
// its shelf. A name that is taken there offers to update that template in place of making a second one.

import { type DslNode, extractSurfaceSummary, type JsonObject, printSurface } from "@moonvane/dsl";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { BookmarkPlus } from "lucide-react";
import { type FormEvent, useEffect, useId, useState } from "react";
import type { SaveAs, Shelves, Template } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { othersGet, worktreeIn, worktreeName } from "../templates/shelves.js";
import { type SurfaceHost, useSurfaceHost } from "./host.js";
import "./save-template.css";

type Shelf = SaveAs["shelf"];

/** What each surface was last saved as in this window, so its sheet opens there and offers to update that template. */
const savedBy = new WeakMap<SurfaceHost, Map<string, { name: string; shelf: Shelf }>>();
function savedIn(host: SurfaceHost) {
  const saved = savedBy.get(host) ?? new Map<string, { name: string; shelf: Shelf }>();
  savedBy.set(host, saved);
  return saved;
}

/** A name as a shelf compares it: its file keeps one line of it. */
const plain = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

const folderName = (cwd: string) => cwd.split("/").filter(Boolean).at(-1) ?? cwd;

/** What the sheet says of the shelf a save goes to: its name, who `has` a template there, and who else gets to see it. */
type Target = { name: string; has: string; says: string | null; templates: readonly Template[] };

/** The two shelves for a session in `cwd`; a project's lists no templates while its kit isn't read. */
function targetsIn(shelves: Shelves | null, cwd: string): Record<Shelf, Target> {
  const own = { name: "Yours, in every project", has: "Your own shelf", says: null, templates: shelves?.own ?? [] };
  const worktree = worktreeIn(shelves, cwd);
  if (worktree) {
    const { branch, templates } = worktree;
    const has = branch ?? "This worktree";
    return { own, project: { name: worktreeName(worktree), has, says: othersGet(worktree, 1), templates } };
  }
  const name = folderName(cwd);
  const templates = shelves?.projects.find((p) => p.folder === cwd)?.templates ?? [];
  return { own, project: { name, has: name, says: null, templates } };
}

/**
 * Saves `dsl` as a template, in place of `old` when that is given: its file goes to the system's trash first, so the
 * name is free and the old content can be put back. Resolves with what to say, and rejects with why it couldn't.
 */
async function saveAs(host: SurfaceHost, cwd: string, dsl: string, as: SaveAs, old: Template | null): Promise<string> {
  const at = as.shelf === "own" ? ({ shelf: as.shelf } as const) : ({ shelf: as.shelf, folder: cwd } as const);
  let trashed = false;
  try {
    if (old) {
      await host.templates.remove({ ...at, file: old.file });
      trashed = true;
    }
    const path = await host.saveTemplate(cwd, dsl, as);
    const file = path.split("/").at(-1) ?? path;
    // Trashing the old file dropped your choice to keep it from Claude.
    if (old && !old.told) await host.templates.tell({ ...at, file }, false);
    const said = as.shelf === "own" ? `${file}, with your own templates` : path;
    return old ? `Updated ${said}. The one before is in the system's trash.` : `Saved as ${said}.`;
  } catch (err) {
    const where = trashed ? " The one before is in the system's trash." : "";
    throw new Error(`Couldn't save the template: ${errorText(err)}${where}`);
  }
}

/** Two choices on a row, moved through with the arrows. */
function Segments<T extends string>(props: {
  labelId: string;
  value: T;
  choices: readonly (readonly [T, string])[];
  onPick: (to: T) => void;
}) {
  return (
    <RadioGroup
      className="kd-segmented"
      aria-labelledby={props.labelId}
      value={props.value}
      onValueChange={(v) => props.onPick(v as T)}
    >
      {props.choices.map(([value, label]) => (
        // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
        <label key={value} className="kd-segment">
          <Radio value={value} className="kd-sr-only" />
          {label}
        </label>
      ))}
    </RadioGroup>
  );
}

function SaveSheet(props: {
  cwd: string;
  surface: DslNode;
  data: JsonObject;
  /** Saved: what to say beside the button. */
  onSaved: (said: string) => void;
  onClose: () => void;
}) {
  const { cwd, surface, data, onSaved, onClose } = props;
  const host = useSurfaceHost();
  const { id, title } = extractSurfaceSummary(surface);
  const saved = savedIn(host);
  const before = saved.get(`${cwd}\n${id}`);
  const [name, setName] = useState(before?.name ?? title);
  // Null until you write one: then it is what the template of that name says already, so an update keeps it.
  const [written, setWritten] = useState<string | null>(null);
  const [shelf, setShelf] = useState<Shelf>(before?.shelf ?? "project");
  const [bare, setBare] = useState(true);
  const [picked, setPicked] = useState<"update" | "both" | null>(null);
  const [shelves, setShelves] = useState<Shelves | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const ids = useId();
  useEffect(() => {
    let open = true;
    host.templates.list(cwd).then(
      (listed) => open && setShelves(listed),
      (err: unknown) => open && setError(`Couldn't read your templates: ${errorText(err)}`),
    );
    return () => {
      open = false;
    };
  }, [host, cwd]);

  const source = printSurface(surface, data);
  const hasData = source.startsWith("# $data:");
  const targets = targetsIn(shelves, cwd);
  const target = targets[shelf];
  const there = target.templates.find((t) => plain(t.name) === plain(name)) ?? null;
  const when = written ?? there?.when ?? "";
  // The one this surface was saved as is the one to update; another that only shares the name stays unless you say so.
  const sameAsBefore = before !== undefined && before.shelf === shelf && plain(before.name) === plain(name);
  const update = there !== null && (picked ?? (sameAsBefore ? "update" : "both")) === "update";

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    // The data is the comment line the source begins with.
    const dsl = hasData && bare ? source.slice(source.indexOf("\n") + 1) : source;
    saveAs(host, cwd, dsl, { name, when: when.trim() || null, shelf }, update ? there : null).then(
      (text) => {
        saved.set(`${cwd}\n${id}`, { name, shelf });
        onSaved(text);
      },
      (err: unknown) => {
        setError(errorText(err));
        setSaving(false);
      },
    );
  };

  return (
    <form
      onSubmit={save}
      // When to use it is one line in the file, so Enter saves there as it does in the name.
      onKeyDown={(e) => {
        const field = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
        if (!field || e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
        e.preventDefault();
        e.currentTarget.requestSubmit();
      }}
    >
      <header className="kd-sheet-bar">
        <PopoverTitle className="kd-sheet-title">Save as template</PopoverTitle>
      </header>
      <div className="kd-sheet-body">
        <label className="kd-sheet-field">
          <span className="kd-sheet-label">Name</span>
          <input
            className="kd-sheet-message kd-save-template-name"
            value={name}
            required
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="kd-sheet-field">
          <label className="kd-sheet-label" htmlFor={`${ids}when`}>
            When to use it
          </label>
          <textarea
            id={`${ids}when`}
            className="kd-sheet-message"
            aria-describedby={`${ids}hint`}
            rows={2}
            value={when}
            onChange={(e) => setWritten(e.target.value)}
          />
          <span id={`${ids}hint`} className="kd-save-template-hint">
            A line on what it shows and what it is for. It is what Claude reads to know when the template fits.
          </span>
        </div>
        <div className="kd-sheet-field">
          <span id={`${ids}shelf`} className="kd-sheet-label">
            Keep it in
          </span>
          <Segments
            labelId={`${ids}shelf`}
            value={shelf}
            choices={[
              ["project", targets.project.name],
              ["own", targets.own.name],
            ]}
            onPick={setShelf}
          />
          {target.says && <span className="kd-save-template-hint">{target.says}</span>}
        </div>
        {hasData && (
          <div className="kd-sheet-field kd-save-template-switch">
            <span>
              <span id={`${ids}bare`}>Leave out its data</span>
              <span className="kd-save-template-hint">
                The template keeps the layout, and asks for the content when it is used.
              </span>
            </span>
            <button
              type="button"
              role="switch"
              className="kd-switch"
              aria-labelledby={`${ids}bare`}
              aria-checked={bare}
              onClick={() => setBare(!bare)}
            />
          </div>
        )}
        {there && (
          <div className="kd-sheet-field">
            <span id={`${ids}there`} className="kd-sheet-label">
              {target.has} has a template called {there.name}
            </span>
            <Segments
              labelId={`${ids}there`}
              value={update ? "update" : "both"}
              choices={[
                ["update", "Update it"],
                ["both", "Keep both"],
              ]}
              onPick={setPicked}
            />
            <span className="kd-save-template-hint">
              {update
                ? "The one that is there goes to the system's trash, where you can get it back."
                : "This one's file gets a number. Nothing is written over."}
            </span>
          </div>
        )}
        {error && (
          <p className="kd-sheet-note kd-sheet-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <footer className="kd-sheet-actions">
        <Button variant="quiet" kbd="Esc" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" kbd="↵" disabled={saving}>
          {update ? "Update" : "Save"}
        </Button>
      </footer>
    </form>
  );
}

/** Saves a surface as it is now as a template, on the shelf of the project in `cwd` or on your own. */
export function SaveTemplateButton(props: { cwd: string; surface: DslNode; data: JsonObject }) {
  // Each opening is a sheet of its own: one that is still closing would keep what the last one held.
  const [opened, setOpened] = useState(0);
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const show = (next: boolean) => {
    if (next) setOpened(opened + 1);
    setOpen(next);
  };
  return (
    <>
      <Popover open={open} onOpenChange={show}>
        <PopoverTrigger className="kd-button" data-variant="quiet">
          <BookmarkPlus className="kd-surf-icon" aria-hidden="true" />
          Save as template
        </PopoverTrigger>
        <PopoverContent
          className="kd-save-template"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={24}
          initialFocus=".kd-save-template-name"
        >
          <SaveSheet
            key={opened}
            {...props}
            onClose={() => setOpen(false)}
            onSaved={(text) => {
              setSaid(text);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {said && (
        <span className="kd-report" role="status">
          {said}
        </span>
      )}
    </>
  );
}

// Save as template (plan LB4, board LB-save): a sheet over the button asks for the template's name, when to use it and
// its shelf. A name that is taken there offers to update that template in place of making a second one.

import { type DslNode, extractSurfaceSummary, type JsonObject, printSurface } from "@moonvane/dsl";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { BookmarkPlus } from "lucide-react";
import { type ComponentProps, type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { SaveAs, ShelfRef, Shelves, Template } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { errorText } from "../error-text.js";
import { othersGet, worktreeIn, worktreeName } from "../templates/shelves.js";
import { type SurfaceHost, useSurfaceHost } from "./host.js";
import "./save-template.css";

type Shelf = SaveAs["shelf"];

/** What each surface was last saved as in this window, so its sheet opens there and offers to update that template. */
const savedBy = new WeakMap<SurfaceHost, Map<string, { name: string; shelf: Shelf }>>();
function savedIn(host: SurfaceHost, isDraft: boolean) {
  // A draft is gone once it is saved, and the next one can have a surface of the same id: nothing of it is kept.
  if (isDraft) return new Map<string, { name: string; shelf: Shelf }>();
  const saved = savedBy.get(host) ?? new Map<string, { name: string; shelf: Shelf }>();
  savedBy.set(host, saved);
  return saved;
}

/** A name as a shelf compares it: its file keeps one line of it. */
const plain = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();

const folderName = (cwd: string) => cwd.split("/").filter(Boolean).at(-1) ?? cwd;

/** What the sheet says of a shelf: its name, who `has` a template there, and who else gets to see one saved there. */
type Target = { name: string; has: string; says: string | null; templates: readonly Template[] };

/** The project's shelf for a session in `cwd`, which lists no templates while its kit isn't read. */
function projectIn(shelves: Shelves | null, cwd: string): Target {
  const worktree = worktreeIn(shelves, cwd);
  if (worktree) {
    const { branch, templates } = worktree;
    return { name: worktreeName(worktree), has: branch ?? "This worktree", says: othersGet(worktree, 1), templates };
  }
  const name = folderName(cwd);
  const templates = shelves?.projects.find((p) => p.folder === cwd)?.templates ?? [];
  return { name, has: name, says: null, templates };
}

type Targets = { project?: Target; own: Target };

/** The shelves a template can be kept on: a project's only where there is one. */
function targetsIn(shelves: Shelves | null, cwd: string | null): Targets {
  const own = { name: "Yours, in every project", has: "Your own shelf", says: null, templates: shelves?.own ?? [] };
  return cwd === null ? { own } : { project: projectIn(shelves, cwd), own };
}

/** The template a shelf has by that name. */
const called = (name: string, { templates }: Target): Template | null =>
  templates.find((t) => plain(t.name) === plain(name)) ?? null;

const choicesOf = ({ project, own }: Targets): (readonly [Shelf, string])[] => [
  ...(project ? [["project", project.name] as const] : []),
  ["own", own.name],
];

/**
 * Saves a template with `save`, in place of `old` when that is given: its file goes to the system's trash first, so the
 * name is free and the old content can be put back. Resolves with what to say, and rejects with why it couldn't.
 */
async function saveAs(
  host: SurfaceHost,
  cwd: string | null,
  save: () => Promise<string>,
  as: SaveAs,
  old: Template | null,
): Promise<string> {
  const at: ShelfRef = as.shelf === "own" || cwd === null ? { shelf: "own" } : { shelf: "project", folder: cwd };
  let trashed = false;
  try {
    if (old) {
      await host.templates.remove({ ...at, file: old.file });
      trashed = true;
    }
    const path = await save();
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

/** A shelf has a template called `name`: whether the save updates that, or keeps both. */
function Taken(props: { whose: string; name: string; update: boolean; onPick: (to: "update" | "both") => void }) {
  const { whose, name, update, onPick } = props;
  const id = useId();
  return (
    <div className="kd-sheet-field">
      <span id={id} className="kd-sheet-label">
        {whose} has a template called {name}
      </span>
      <Segments
        labelId={id}
        value={update ? "update" : "both"}
        choices={[
          ["update", "Update it"],
          ["both", "Keep both"],
        ]}
        onPick={onPick}
      />
      <span className="kd-save-template-hint">
        {update
          ? "The one that is there goes to the system's trash, where you can get it back."
          : "This one's file gets a number. Nothing is written over."}
      </span>
    </div>
  );
}

/** The shelves for a session in `cwd`, read as the sheet opens; null until then. */
function useListed(host: SurfaceHost, cwd: string | null, onError: (why: string) => void): Shelves | null {
  const [shelves, setShelves] = useState<Shelves | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a sheet reads them once, whoever hears why it couldn't.
  useEffect(() => {
    let open = true;
    host.templates.list(cwd ?? undefined).then(
      (listed) => open && setShelves(listed),
      (err: unknown) => open && onError(`Couldn't read your templates: ${errorText(err)}`),
    );
    return () => {
      open = false;
    };
  }, [host, cwd]);
  return shelves;
}

/** A template's name, and when to use it. */
type Said = Pick<SaveAs, "name" | "when">;
/** What the sheet begins with: the name it was saved by before, else what it says of itself, else its title. */
const beginsAs = (before: string | undefined, from: Said | undefined, title: string): Said => ({
  name: before ?? from?.name ?? title,
  when: from?.when ?? null,
});

function SaveSheet(props: {
  /** The folder whose project shelf it offers; null where there is none, as for a draft no talk began on. */
  cwd: string | null;
  surface: DslNode;
  data: JsonObject;
  /** Writes the template `dsl` as the sheet says, and resolves with its path. */
  save: (host: SurfaceHost, dsl: string, as: SaveAs) => Promise<string>;
  /** A template's draft: it keeps its data, which is an example, for the Library to show the template with. */
  isDraft: boolean;
  /** What a draft says of itself already, which the sheet begins with. */
  from?: Said | undefined;
  /** Saved: what to say beside the button. */
  onSaved: (said: string) => void;
  onClose: () => void;
}) {
  const { cwd, surface, data, save: write, isDraft, from, onSaved, onClose } = props;
  const host = useSurfaceHost();
  const { id, title } = extractSurfaceSummary(surface);
  const saved = savedIn(host, isDraft);
  const before = saved.get(`${cwd}\n${id}`);
  const begins = beginsAs(before?.name, from, title);
  const [name, setName] = useState(begins.name);
  // Null until you write one: then it is what the template of that name says already, so an update keeps it.
  const [written, setWritten] = useState<string | null>(begins.when);
  const [shelf, setShelf] = useState<Shelf>(before?.shelf ?? (cwd === null ? "own" : "project"));
  const [bare, setBare] = useState(true);
  const [picked, setPicked] = useState<"update" | "both" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shelves = useListed(host, cwd, setError);
  const [saving, setSaving] = useState(false);
  const ids = useId();

  const source = printSurface(surface, data);
  const hasData = !isDraft && source.startsWith("# $data:");
  const targets = targetsIn(shelves, cwd);
  const target = targets[shelf] ?? targets.own;
  const there = called(name, target);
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
    const as = { name, when: when.trim() || null, shelf };
    saveAs(host, cwd, () => write(host, dsl, as), as, update ? there : null).then(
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
          <Segments labelId={`${ids}shelf`} value={shelf} choices={choicesOf(targets)} onPick={setShelf} />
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
        {there && <Taken whose={target.has} name={there.name} update={update} onPick={setPicked} />}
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

/** The sheet, over the button that opens it. */
function SavePopover(props: {
  open: boolean;
  onOpen: (open: boolean) => void;
  /** The button's kind, and what it says. */
  variant: "primary" | "quiet";
  label: ReactNode;
  align: "start" | "end";
  sheet: Omit<ComponentProps<typeof SaveSheet>, "onClose">;
}) {
  const { open, onOpen, variant, label, align, sheet } = props;
  // Each opening is a sheet of its own: one that is still closing would keep what the last one held.
  const opened = useRef(0);
  const was = useRef(open);
  if (open && !was.current) opened.current += 1;
  was.current = open;
  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger className="kd-button" data-variant={variant}>
        {label}
      </PopoverTrigger>
      <PopoverContent
        className="kd-save-template"
        side="top"
        align={align}
        sideOffset={8}
        collisionPadding={24}
        initialFocus=".kd-save-template-name"
      >
        <SaveSheet
          key={opened.current}
          {...sheet}
          onClose={() => onOpen(false)}
          onSaved={(text) => {
            sheet.onSaved(text);
            onOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Saves a surface as it is now as a template, on the shelf of the project in `cwd` or on your own. */
export function SaveTemplateButton(props: { cwd: string; surface: DslNode; data: JsonObject }) {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  return (
    <>
      <SavePopover
        open={open}
        onOpen={setOpen}
        variant="quiet"
        label={
          <>
            <BookmarkPlus className="kd-surf-icon" aria-hidden="true" />
            Save as template
          </>
        }
        align="start"
        sheet={{
          ...props,
          save: (host, dsl, as) => host.saveTemplate(props.cwd, dsl, as),
          isDraft: false,
          onSaved: setSaid,
        }}
      />
      {said && (
        <span className="kd-report" role="status">
          {said}
        </span>
      )}
    </>
  );
}

/**
 * Names and saves a template's draft (plan LB11), with the same sheet. `surface` is null while the draft can't be
 * saved: nothing is drawn in it, or what is has a mistake.
 */
export function NameAndSave(props: {
  cwd: string | null;
  surface: DslNode | null;
  data: JsonObject;
  save: (as: SaveAs) => Promise<string>;
  onSaved: (said: string) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  variant: "primary" | "quiet";
  align: "start" | "end";
  /** What the button says, for a draft that has a template already. */
  name?: string;
  from?: Said;
  kbd?: string;
}) {
  const { cwd, surface, data, save, onSaved, open, onOpen, variant, align, name = "Name and save", from, kbd } = props;
  if (!surface)
    return (
      <Button variant={variant} {...(kbd && { kbd })} disabled>
        {name}
      </Button>
    );
  return (
    <SavePopover
      {...{ open, onOpen, variant, align }}
      label={
        <>
          {name}
          {kbd && <Kbd keys={kbd} />}
        </>
      }
      sheet={{ cwd, surface, data, save: (_host, _dsl, as) => save(as), isDraft: true, from, onSaved }}
    />
  );
}

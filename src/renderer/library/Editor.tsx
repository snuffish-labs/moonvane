// The Library's editor (plan LB7): a template's source beside its picture, which follows what is written. The file
// changes only on Save, and what it held goes to the trash first.

import { type MacroSet, NO_MACROS } from "@moonvane/dsl";
import { type KeyboardEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { Template } from "../../shared/templates.js";
import { Button } from "../../ui/components/Button.js";
import { KeysFooter } from "../../ui/components/KeysFooter.js";
import { isKey, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { shortPath } from "../window/sessions.js";
import { Drawn } from "./Drawn.js";
import type { TemplateEdit } from "./place.js";
import { type Mistake, macrosAt, mistakesIn, problemText } from "./shelves.js";

type Said = { text: string; failed: boolean };
type Change = (to: TemplateEdit | null) => void;

/**
 * Reads the template's file and its kit's macros, and again whenever a shelf's files change. Text nobody changed here
 * follows the file; text that was changed stays, and `outside` then says that the file is no longer what it was.
 */
function useFile(templates: TemplatesBridge, edit: TemplateEdit, onEdit: Change) {
  const [macros, setMacros] = useState<MacroSet>(NO_MACROS);
  const [outside, setOutside] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const latest = useRef(edit);
  latest.current = edit;
  const { at } = edit;
  useEffect(() => {
    let open = true;
    const read = () =>
      Promise.all([templates.list(), templates.read(at)]).then(
        ([shelves, held]) => {
          if (!open) return;
          setFailed(null);
          setMacros(macrosAt(shelves, at));
          const { source } = latest.current;
          if (source?.was === held) return;
          const mine = source !== null && source.text !== source.was && source.text !== held;
          onEdit({ ...latest.current, source: { was: held, text: mine ? source.text : held } });
          setOutside(mine);
        },
        (err: unknown) => open && setFailed(`Couldn't read the template: ${errorText(err)}`),
      );
    void read();
    const off = templates.onChange(() => void read());
    return () => {
      open = false;
      off();
    };
  }, [templates, at, onEdit]);
  return { macros, outside, failed, latest, saved: () => setOutside(false) };
}

/** The source as lines with their numbers, a line with a mistake marked. Each line is as long as it is written. */
function Source(props: {
  name: string;
  text: string;
  mistakes: readonly Mistake[];
  field: RefObject<HTMLTextAreaElement | null>;
  onText: (text: string) => void;
}) {
  const { name, text, mistakes, field, onText } = props;
  const numbers = Array.from({ length: text.split("\n").length }, (_, i) => i + 1);
  return (
    <div className="kd-library-source">
      <div className="kd-library-source-numbers" aria-hidden="true">
        {numbers.map((n) => (
          <span key={n} data-mistake={mistakes.some((m) => m.line === n) || undefined}>
            {n}
          </span>
        ))}
      </div>
      <textarea
        ref={field}
        className="kd-library-source-text"
        aria-label={`Source of ${name}`}
        rows={numbers.length}
        wrap="off"
        spellCheck={false}
        value={text}
        onChange={(e) => onText(e.target.value)}
      />
    </div>
  );
}

const counted = (n: number) => (n === 1 ? "1 mistake" : `${n} mistakes`);

/** Where the source's `line` and `col` are in its text, for the cursor. */
const offsetOf = (text: string, { line, col }: Mistake) =>
  text
    .split("\n")
    .slice(0, line - 1)
    .reduce((sum, one) => sum + one.length + 1, 0) +
  col -
  1;

/** The picture beside the source: the text as it last was without a mistake, drawn as the Library draws a template. */
function Picture(props: { edit: TemplateEdit; good: string | null; macros: MacroSet; failed: string | null }) {
  const { edit, good, macros, failed } = props;
  const { at, name } = edit;
  const where = at.shelf === "own" ? "Yours" : `.moonvane/surfaces/ · ${shortPath(at.folder)}`;
  return (
    <aside className="kd-library-panel" aria-label="Picture">
      <h2 className="kd-library-panel-title">{name}</h2>
      <p className="kd-library-panel-meta">
        {where} · {at.file} · follows the source as you type
      </p>
      <h3 className="kd-library-panel-head">How it looks, with example numbers</h3>
      {failed && (
        <p className="kd-library-error" role="alert">
          {failed}
        </p>
      )}
      {good === null ? (
        !failed && <p className="kd-library-note">Nothing to draw until the source has no mistake.</p>
      ) : (
        <div className="kd-library-drawn">
          <Drawn source={good} macros={macros} />
        </div>
      )}
    </aside>
  );
}

/** What Save says once the file is written, with what main found wrong with it. */
const savedText = (problem: Template["problem"]): Said =>
  problem === null
    ? { text: "Saved. What the file held before is in the trash.", failed: false }
    : {
        text: `Saved, with what the file held before in the trash. No surface can start from it now. ${problemText(problem)}`,
        failed: true,
      };

export function EditTemplate(props: { templates: TemplatesBridge; mac: boolean; edit: TemplateEdit; onEdit: Change }) {
  const { templates, mac, edit, onEdit } = props;
  const chips = useKeys(mac);
  const { macros, outside, failed, latest, saved } = useFile(templates, edit, onEdit);
  const { source, name } = edit;
  const text = source?.text ?? "";
  const mistakes = useMemo(() => (source ? mistakesIn(source.text, macros) : []), [source, macros]);
  // The picture keeps the last text that could be drawn, so it doesn't go away with each letter of a word half written.
  const [good, setGood] = useState<string | null>(null);
  if (source && mistakes.length === 0 && good !== source.text) setGood(source.text);
  const changed = source !== null && source.text !== source.was;
  const [asking, setAsking] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const read = source !== null;
  useEffect(() => {
    if (read) field.current?.focus();
  }, [read]);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  const busy = useRef(false);
  const save = () => {
    if (!source || !changed || busy.current) return;
    busy.current = true;
    templates
      .write(edit.at, source.was, source.text)
      .then(
        (problem) => {
          const now = latest.current;
          // What was written meanwhile stays, as a change that isn't saved yet.
          onEdit({ ...now, source: { was: source.text, text: now.source?.text ?? source.text } });
          saved();
          setSaid(savedText(problem));
        },
        (err: unknown) => setSaid({ text: `Couldn't save “${name}”: ${errorText(err)}`, failed: true }),
      )
      .finally(() => {
        busy.current = false;
      });
  };
  const close = () => (changed ? setAsking(true) : onEdit(null));
  const stay = () => {
    setAsking(false);
    field.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const act = isKey(e.nativeEvent, "library.save", mac) ? save : e.key === "Escape" ? (asking ? stay : close) : null;
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  };
  const toMistake = (mistake: Mistake) => {
    const at = offsetOf(text, mistake);
    field.current?.focus();
    field.current?.setSelectionRange(at, at);
  };
  const state = !read ? "reading" : changed ? "changed, not saved yet" : "as its file has it";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys are the editor's, wherever in it the focus is.
    <section className="kd-library" data-editing aria-label="Library" onKeyDown={onKeyDown}>
      <header className="kd-library-head">
        <h1 className="kd-library-title">Library</h1>
        <p className="kd-library-editing">Editing “{name}”</p>
      </header>
      <section className="kd-library-main kd-library-editor" aria-label="Edit template">
        <p className="kd-library-panel-head">Edit template · {state}</p>
        {read && (
          <Source
            name={name}
            text={text}
            mistakes={mistakes}
            field={field}
            onText={(to) => onEdit({ ...edit, source: { was: source.was, text: to } })}
          />
        )}
        {outside && (
          <p className="kd-library-note" role="status">
            The file changed outside MoonVane since you opened it. Save puts your text in its place, and what it holds
            now goes to the trash.
          </p>
        )}
        {read && (
          <ul
            className="kd-library-mistakes"
            aria-label={mistakes.length === 0 ? "No mistakes" : counted(mistakes.length)}
          >
            {mistakes.map((m) => (
              <li key={`${m.line}:${m.col} ${m.message}`}>
                <button type="button" className="kd-library-mistake" onClick={() => toMistake(m)}>
                  Line {m.line}, column {m.col}: {m.message}
                </button>
              </li>
            ))}
          </ul>
        )}
        {said && (
          <p className={said.failed ? "kd-library-error" : "kd-library-note"} role={said.failed ? "alert" : "status"}>
            {said.text}
          </p>
        )}
        {asking ? (
          <div className="kd-library-actions" role="alertdialog" aria-label="Your changes aren't saved">
            <span className="kd-library-leaving">Your changes aren't saved.</span>
            <span className="kd-library-actions-gap" />
            <Button variant="quiet" ref={keep} kbd="Esc" onClick={stay}>
              Keep editing
            </Button>
            <Button variant="secondary" onClick={() => onEdit(null)}>
              Discard changes
            </Button>
          </div>
        ) : (
          <div className="kd-library-actions">
            <span className="kd-library-actions-gap" />
            <Button variant="quiet" kbd="Esc" onClick={close}>
              Close
            </Button>
            <Button variant="primary" kbd={chips("library.save")} disabled={!changed} onClick={save}>
              Save
            </Button>
          </div>
        )}
      </section>
      <Picture edit={edit} good={good} macros={macros} failed={failed} />
      <KeysFooter
        className="kd-library-foot"
        hints={[
          [[chips("library.save")], "save"],
          [["Esc"], "close"],
        ]}
      />
    </section>
  );
}

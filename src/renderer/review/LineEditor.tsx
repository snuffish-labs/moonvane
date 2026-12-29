// The field you change a file's lines in, in the diff where they stand (LD14, board V-edit).

import type { Hunk } from "@moonvane/core";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Code } from "../../ui/components/Diff.js";
import { colourLines, languageOf, type Token } from "../code/highlight.js";
import { errorText } from "../error-text.js";
import { modKey } from "../keys.js";
import { sendKey } from "../parts/SendFrame.js";
import { asText, type Caret, caretAt, carryColours, type Editing, editHunk, placeIn } from "./edit-lines.js";

/** What the review does with the lines being changed. */
export type EditActs = {
  /** Saves them; the field goes once the diff has them. */
  onSave: (hunk: Hunk, caret: Caret) => Promise<void>;
  onLeave: () => void;
};

/** The text in its colours; a file with no grammar has none, and nor do words whose colours can't be read. */
function useColoursOf(text: string, path: string): readonly (readonly Token[])[] {
  const lang = languageOf(path);
  const [had, setHad] = useState<{ text: string; lines: readonly (readonly Token[])[] }>({ text: "", lines: [[]] });
  useEffect(() => {
    if (!lang) return;
    let live = true;
    colourLines(text, lang).then(
      (lines) => live && setHad({ text, lines }),
      // The diff around it says why colouring failed.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [text, lang]);
  return had.text === text ? had.lines : carryColours(had, text);
}

/** "lines 43 to 46 of AccountPage.tsx" */
const linesIn = (at: Editing): string =>
  `${at.end === undefined ? `line ${at.line}` : `lines ${at.line} to ${at.end}`} of ${at.path.slice(at.path.lastIndexOf("/") + 1)}`;

type Saving = { state: "no" } | { state: "saving" } | { state: "failed"; message: string };

export function LineEditor(
  props: EditActs & {
    at: Editing;
    /** The lines as they are. */
    lines: readonly string[];
    /** All of the file, which the lines are saved into; null until it is read. */
    whole: readonly string[] | null;
    mac: boolean;
  },
) {
  const { at, lines, whole, onSave, onLeave, mac } = props;
  const [was] = useState(() => asText(lines));
  const [text, setText] = useState(was);
  const [saving, setSaving] = useState<Saving>({ state: "no" });
  const box = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  const coloured = useColoursOf(text, at.path);
  const changed = text !== was;
  const busy = saving.state === "saving";
  const place = linesIn(at);

  // biome-ignore lint/correctness/useExhaustiveDependencies: as it opens; other lines are another field.
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    const caret = placeIn(was, at);
    field.current?.setSelectionRange(caret, caret);
    box.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  // Under many lines the foot can be out of sight.
  useEffect(() => {
    if (saving.state === "failed") foot.current?.scrollIntoView?.({ block: "nearest" });
  }, [saving]);

  const save = () => {
    if (!changed || !whole || busy) return;
    setSaving({ state: "saving" });
    const caret = caretAt(text, field.current?.selectionStart ?? 0, at);
    onSave(editHunk(whole, at, text), caret).catch((err: unknown) =>
      setSaving({ state: "failed", message: errorText(err) }),
    );
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The review's keys are letters typed here, and its ⌘↵ sends the review.
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (sendKey(e)) {
      e.preventDefault();
      if (!e.repeat) save();
    } else if (e.key === "Escape" && !busy) {
      e.preventDefault();
      onLeave();
    }
  };

  return (
    <section ref={box} className="kd-review-edit" aria-label={`Change ${place}`} data-writing="" onKeyDown={onKeyDown}>
      <div className="kd-review-edit-lines">
        <div className="kd-review-edit-numbers" aria-hidden="true">
          {coloured.map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a line's place is its number.
            <span key={i}>{at.line + i}</span>
          ))}
        </div>
        <div className="kd-review-edit-code">
          {/* Drawn under the field, whose own words are clear: a field has one colour. */}
          <div aria-hidden="true">
            {coloured.map((line, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a line's place in the field is its identity.
              <div key={i}>
                {line.map((t, j) =>
                  t.role ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: a token's place in its line is its identity.
                    <Code key={j} kind={t.role} inside={t.in}>
                      {t.text}
                    </Code>
                  ) : (
                    t.text
                  ),
                )}
              </div>
            ))}
          </div>
          <div data-words={changed ? "" : undefined}>
            <textarea
              ref={field}
              aria-label={`L${place.slice(1)}`}
              value={text}
              readOnly={busy}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              onChange={(e) => setText(e.target.value)}
            />
          </div>
        </div>
      </div>
      <div ref={foot} className="kd-review-edit-foot">
        {saving.state === "failed" ? (
          <p className="kd-review-error" role="alert">
            {saving.message}
          </p>
        ) : (
          <p>{text === "" && changed ? `Takes away ${place}` : `L${place.slice(1)}`}</p>
        )}
        <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onLeave}>
          Cancel
        </Button>
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!changed || !whole || busy} onClick={save}>
          Save
        </Button>
      </div>
    </section>
  );
}

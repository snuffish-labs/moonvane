// The handoff sheet (plan M4 HO1c, board I · 2 Review the handoff): Claude writes the handoff from a fork of the
// session (HO1a), you edit it, and Save only writes your edits over the file. Start and the next session's settings
// come with HO1d.

import type { HandoffOutline } from "@kladler/core";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useEffect, useState } from "react";
import type { WrittenHandoff } from "../../handoffs.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { modKey } from "../keys.js";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The outline's sections, in the file's order and with its headings; lists are edited one item per line. */
const SECTIONS: { key: keyof HandoffOutline; heading: string }[] = [
  { key: "goal", heading: "Goal of the plan" },
  { key: "done", heading: "Done in this phase" },
  { key: "decisions", heading: "Decisions and why" },
  { key: "didntWork", heading: "What didn't work" },
  { key: "next", heading: "Next steps" },
  { key: "readFirst", heading: "Read first" },
  { key: "questions", heading: "Open questions" },
];

type Draft = Record<keyof HandoffOutline, string>;

const draftOf = (o: HandoffOutline): Draft =>
  Object.fromEntries(
    SECTIONS.map(({ key }) => {
      const v = o[key];
      return [key, typeof v === "string" ? v : v.join("\n")];
    }),
  ) as Draft;

const lines = (text: string) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** What the edited text saves as: one item per non-empty line in a list. */
function outlineOfDraft(d: Draft): HandoffOutline {
  return {
    goal: d.goal.trim(),
    done: d.done.trim(),
    decisions: lines(d.decisions),
    didntWork: lines(d.didntWork),
    next: lines(d.next),
    readFirst: lines(d.readFirst),
    questions: lines(d.questions),
  };
}

/** About how many tokens the handoff costs the session that reads it: some four characters a token. */
function tokensAbout(d: Draft): string {
  const n = Math.round(Object.values(d).join("\n").length / 4);
  return n < 1000 ? `about ${n} tokens` : `about ${(n / 1000).toFixed(1)}k tokens`;
}

/** The file from the repository's root, as the board writes it: `docs/handoffs/checkout-rewrite/1-to-2.md`. */
const inRepo = (file: string) => /docs[\\/]handoffs[\\/].*$/.exec(file)?.[0].replaceAll("\\", "/") ?? file;

function Checks({ handoff }: { handoff: WrittenHandoff }) {
  const c = handoff.checks;
  const rows: [string, string][] = [
    ["Branch", c.branch ?? "none"],
    ["Last commit", c.commit ?? "none"],
    ["Uncommitted", c.uncommitted === 0 ? "none" : `${c.uncommitted} ${c.uncommitted === 1 ? "file" : "files"}`],
    ["This session used", c.tokens === null ? "unknown" : `${Math.round(c.tokens / 1000)}k tokens`],
  ];
  return (
    <aside className="kd-handoff-side" aria-labelledby="kd-handoff-checks">
      <h3 id="kd-handoff-checks" className="kd-handoff-caps">
        Klådler checks and adds
      </h3>
      <dl className="kd-handoff-checks">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="kd-sheet-note">
        CLAUDE.md, your settings and plan.md load in every session anyway, so the handoff leaves them out.
      </p>
    </aside>
  );
}

/**
 * Mounted while open. `pending` is the handoff main is writing; `retry` asks for it again after a failure. Cancel (Esc)
 * keeps the file as Claude wrote it; Save only (⌘S) writes the edits over it and closes.
 */
export function HandoffSheet(props: {
  mac: boolean;
  pending: Promise<WrittenHandoff>;
  retry: () => void;
  save: (file: string, outline: HandoffOutline) => Promise<WrittenHandoff>;
  /** Says where the edits went, once they are saved. */
  onSaved: (text: string) => void;
  onClose: () => void;
}) {
  const { mac, pending, retry, save, onSaved, onClose } = props;
  const [handoff, setHandoff] = useState<WrittenHandoff | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    setError(null);
    pending.then(
      (h) => {
        if (gone) return;
        setHandoff(h);
        setDraft(draftOf(h.outline));
      },
      (err: unknown) => !gone && setError(`Claude couldn't write the handoff: ${errorText(err)}`),
    );
    return () => {
      gone = true;
    };
  }, [pending]);
  const saveOnly = () => {
    if (!handoff || !draft) return;
    save(handoff.file, outlineOfDraft(draft)).then(
      (saved) => {
        onSaved(`Saved the handoff to ${inRepo(saved.file)}`);
        onClose();
      },
      (err: unknown) => setError(`Couldn't save the handoff: ${errorText(err)}`),
    );
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (!mod || e.shiftKey || e.altKey || e.key.toLowerCase() !== "s") return;
    e.preventDefault();
    saveOnly();
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-handoff"
        aria-label="Hand off"
        // On the handoff, not Close: Tab goes on to its first section, and ↵ closes nothing by mistake.
        initialFocus=".kd-handoff-main"
        onKeyDown={onKeyDown}
      >
        <header className="kd-handoff-head">
          <div className="kd-handoff-heading">
            <h2 className="kd-handoff-title">Hand off to a new session</h2>
            <p className="kd-sheet-note">Claude wrote this from this session. Edit anything, then save it.</p>
          </div>
          <button type="button" className="kd-handoff-close" aria-label="Close" onClick={onClose}>
            <Kbd keys="Esc" />
          </button>
        </header>
        <div className="kd-handoff-body">
          <div className="kd-handoff-main" tabIndex={-1}>
            {handoff && draft ? (
              <>
                <p className="kd-handoff-file">
                  <span>{inRepo(handoff.file)} · git-ignored</span>
                  <span>{tokensAbout(draft)}</span>
                </p>
                <div className="kd-handoff-outline">
                  {SECTIONS.map(({ key, heading }) => (
                    <label key={key} className="kd-handoff-section">
                      <span className="kd-handoff-caps">{heading}</span>
                      <textarea
                        className="kd-handoff-text"
                        value={draft[key]}
                        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              </>
            ) : (
              !error && (
                <p className="kd-sheet-note">
                  Claude is writing the handoff from a copy of this session, which stays as it was. This takes a minute
                  or two.
                </p>
              )
            )}
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
          {handoff && <Checks handoff={handoff} />}
        </div>
        <footer className="kd-handoff-foot">
          <p className="kd-sheet-note">This session stays open and in History.</p>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          {error && !handoff ? (
            <Button variant="secondary" onClick={retry}>
              Try again
            </Button>
          ) : (
            <Button variant="secondary" kbd={modKey(mac, "S")} disabled={!draft} onClick={saveOnly}>
              Save only
            </Button>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}

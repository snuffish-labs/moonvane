// What the Tasks sheet has for an issue on GitHub (plan GH11, board GH-sub-issues): each row opens to its text, and you can
// write one of your own, also while Claude still reads.

import type { Teammate } from "@moonvane/azure-devops/protocol";
import { ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Button } from "../../../ui/components/Button.js";
import { typing } from "../../keys.js";
import { useRestingField } from "../../markdown/Resting.js";
import { loginsIn } from "./Mention.js";
import type { Found, Row } from "./Tasks.js";
import { Who } from "./Who.js";

/** The longest title both places take. */
const TITLE = 255;

type Change = (to: Partial<Row>) => void;

function SubIssue({ row, people, busy, onRow }: { row: Row; people: Teammate[]; busy: boolean; onRow: Change }) {
  const { on, title, text = "", open = false, made } = row;
  const field = useRef<HTMLInputElement>(null);
  // One of your own starts empty, and you came to write it.
  const own = useRef(title === "" && open);
  useEffect(() => {
    if (own.current) field.current?.focus();
  }, []);
  const fixed = busy || row.sent === true;
  const named = title.trim() || "the new one";
  const { written, markdownSwitch, around } = useRestingField({
    ...{ value: text, onChange: (next) => onRow({ text: next }), label: `Text of “${named}”`, hint: "Text" },
    ...{ lines: false, disabled: fixed },
  });
  if (made !== undefined)
    return (
      <li className="kd-split-row" data-made>
        <span aria-hidden="true">✓</span>
        <span>{title}</span>
        <span className="kd-split-made">#{made}</span>
      </li>
    );
  // Who gets it shows also while the others are read, or can't be: it is sent all the same.
  const { who } = row;
  const listed = who === null || people.some((p) => p.id === who) ? people : [...people, { id: who, name: who }];
  return (
    <li className="kd-split-row kd-sub-issue" data-off={!on || undefined} data-open={open || undefined}>
      <input
        type="checkbox"
        aria-label={`Make “${named}”`}
        checked={on}
        disabled={busy}
        onChange={(e) => onRow({ on: e.target.checked })}
      />
      <input
        ref={field}
        type="text"
        aria-label="Title"
        placeholder="Title"
        maxLength={TITLE}
        value={title}
        disabled={fixed}
        onChange={(e) => onRow({ title: e.target.value })}
      />
      {listed.length > 0 && <Who row={row} people={listed} disabled={fixed} onWho={(who) => onRow({ who })} />}
      <button
        type="button"
        className="kd-sub-issue-open"
        aria-label={`Text of “${named}”`}
        aria-expanded={open}
        onClick={() => onRow({ open: !open })}
      >
        <ChevronRight size={14} aria-hidden="true" />
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: the field's keys and focus, and those of its switch
        <div className="kd-sub-issue-text" {...around}>
          {written}
          {markdownSwitch}
        </div>
      )}
    </li>
  );
}

/** Where they go and whom GitHub tells: whoever gets one, and those named in a text, which may be folded. */
function Hint({ rows, repository }: { rows: readonly Row[]; repository: string }) {
  const texts = rows.filter((r) => r.on && r.made === undefined).map((r) => `${r.title}\n${r.text ?? ""}`);
  const named = [...new Set(texts.flatMap(loginsIn).map(({ name }) => `@${name}`))];
  return (
    <p className="kd-sheet-note">
      Open a row to read and change its text. They go in {repository}, and GitHub tells whoever gets one
      {named.length > 0 && ` and ${new Intl.ListFormat("en").format(named)}, named in a text`}.
    </p>
  );
}

export function SubIssues(props: {
  /** The one the issue is in, with its owner. */
  repository: string;
  found: Found;
  team: Teammate[] | { error: string };
  busy: boolean;
  /** Claude's suggestion didn't come. */
  failed: boolean;
  onRow: (key: number, change: Partial<Row>) => void;
  onOwn: () => void;
}) {
  const { repository, found, team, busy, failed, onRow, onOwn } = props;
  const { rows } = found;
  const people = "error" in team ? [] : team;
  // On the window: the sheet opens with its focus on Close, outside this. Before the paint, so N works once it shows.
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (busy || e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (e.key.toLowerCase() !== "n") return;
      e.preventDefault();
      onOwn();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onOwn]);
  return (
    <>
      {rows.length > 0 ? (
        <ul className="kd-split-rows">
          {rows.map((row) => (
            <SubIssue key={row.key} {...{ row, people, busy }} onRow={(to) => onRow(row.key, to)} />
          ))}
        </ul>
      ) : (
        !found.reading && !failed && <p className="kd-sheet-note">Claude found no sub-issue that is missing.</p>
      )}
      <Button variant="secondary" kbd="N" disabled={busy} onClick={onOwn}>
        Write one of your own
      </Button>
      {rows.length > 0 && <Hint {...{ rows, repository }} />}
      {"error" in team && <p className="kd-sheet-note kd-sheet-error">Couldn't read who can get one. {team.error}</p>}
    </>
  );
}

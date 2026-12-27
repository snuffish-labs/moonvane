// Another branch…, under Lands on in a session row's right-click menu (decision 2101): every branch work can land on,
// in the palette's own look.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useEffect, useState } from "react";
import { errorText } from "../error-text.js";
import { ranked } from "../fuzzy.js";
import { useActiveInView, usePointerMoved } from "../in-view.js";
import "../palette/palette.css";

const LABEL = "Pick the branch this work lands on";

/** Mounted while open, so each open reads the branches again. ↑ and ↓ move, ↵ picks and closes. */
export function BranchPicker(props: {
  read: () => Promise<string[]>;
  onPick: (branch: string) => void;
  onClose: () => void;
}) {
  const { read, onPick, onClose } = props;
  const [branches, setBranches] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read once as it opens; `read` is new on every draw.
  useEffect(() => {
    read().then(setBranches, (err: unknown) => setError(errorText(err)));
  }, []);
  const rows = ranked(branches ?? [], query.trim(), (name) => name);
  const at = Math.min(active, rows.length - 1);
  const idOf = (index: number) => `kd-branch-${index}`;
  const current = rows[at];
  useActiveInView(current === undefined ? undefined : idOf(at), rows.join("\n"));
  const moved = usePointerMoved();
  const pick = (branch: string) => {
    onClose();
    onPick(branch);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step !== 0 && rows.length > 0) {
      e.preventDefault();
      setActive((at + step + rows.length) % rows.length);
    } else if (e.key === "Enter" && current !== undefined) {
      e.preventDefault();
      pick(current);
    }
  };
  const none = query.trim() ? `Nothing matches “${query.trim()}”.` : "There is no other branch here.";
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-palette" aria-label={LABEL} initialFocus=".kd-palette-find">
        <div className="kd-palette-search">
          <input
            className="kd-palette-find"
            role="combobox"
            aria-expanded="true"
            aria-controls="kd-branch-list"
            aria-activedescendant={current === undefined ? undefined : idOf(at)}
            aria-label={LABEL}
            placeholder={LABEL}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        {error !== null && (
          <p className="kd-palette-note" role="alert">
            Couldn't read the branches: {error}
          </p>
        )}
        <div id="kd-branch-list" className="kd-palette-list" role="listbox" aria-label="Branches">
          {branches !== null && rows.length === 0 && (
            <p className="kd-palette-note" role="status">
              {none}
            </p>
          )}
          {rows.map((name, i) => (
            // Keys stay in the search box (aria-activedescendant); a click picks too.
            // biome-ignore lint/a11y/useKeyWithClickEvents: ↑ ↓ ↵ are handled on the combobox that owns this list.
            <div
              key={name}
              id={idOf(i)}
              className="kd-palette-item"
              role="option"
              tabIndex={-1}
              aria-selected={i === at}
              onClick={() => pick(name)}
              onMouseMove={(e) => moved(e) && setActive(i)}
            >
              <span className="kd-palette-text">
                <span className="kd-palette-label">{name}</span>
              </span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

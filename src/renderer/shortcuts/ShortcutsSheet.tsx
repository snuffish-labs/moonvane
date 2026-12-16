import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { findShortcuts, type ShortcutGroup, type ShortcutScope } from "../keys.js";
import "./shortcuts.css";

/**
 * The `?` sheet (plan M2 S4): the window's keys one scope at a time, opening on the scope of the view behind it, with
 * a search over every scope's names and keys. Klådler's window mounts it while open, so each open starts afresh.
 */
export function ShortcutsSheet(props: {
  groups: readonly ShortcutGroup[];
  scope: ShortcutScope;
  onKeyboardSettings: () => void;
  onClose: () => void;
}) {
  const { groups, onKeyboardSettings, onClose } = props;
  const [scope, setScope] = useState<ShortcutGroup["title"]>(props.scope);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  const shown = searching ? findShortcuts(groups, query) : groups.filter((g) => g.title === scope);
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-keys-sheet" aria-label="Keyboard shortcuts" initialFocus=".kd-keys-find">
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Keyboard shortcuts</h2>
          <Button variant="quiet" onClick={onKeyboardSettings}>
            Keyboard settings
          </Button>
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-keys-top">
          <input
            className="kd-keys-find"
            type="search"
            aria-label="Find a shortcut"
            placeholder="Find a shortcut in every scope"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <RadioGroup
            className="kd-segmented"
            aria-label="Scope"
            // While searching, the results come from every scope, so no tab is picked.
            value={searching ? "" : scope}
            onValueChange={(v) => {
              setScope(groups.find((g) => g.title === v)?.title ?? props.scope);
              setQuery("");
            }}
          >
            {groups.map((g) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={g.title} className="kd-segment">
                <Radio value={g.title} className="kd-sr-only" />
                {g.title}
              </label>
            ))}
          </RadioGroup>
        </div>
        <div className="kd-keys">
          {shown.length === 0 && <p className="kd-keys-note">No shortcut matches “{query.trim()}”.</p>}
          {shown.map((g) => (
            <section key={g.title} className="kd-keys-group" aria-label={g.title}>
              {searching && <h3 className="kd-keys-title">{g.title}</h3>}
              <dl className="kd-keys-rows">
                {g.rows.map((r) => (
                  <div key={`${r.keys} ${r.name}`} className="kd-keys-row">
                    <dt title={r.name}>{r.name}</dt>
                    <dd>
                      <Kbd keys={r.keys} />
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p className="kd-keys-note kd-keys-foot">
          Single letters work only where they are shown, never while typing. Press ? anywhere to open this.
        </p>
      </DialogContent>
    </Dialog>
  );
}

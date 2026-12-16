import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { findShortcuts, type ShortcutGroup } from "../keys.js";
import "./shortcuts.css";

/**
 * The `?` sheet (plan M2 S4): every key the window has, by where it works, with a search over names and keys.
 * Klådler's window mounts it while open, so each open starts with an empty search.
 */
export function ShortcutsSheet({ groups, onClose }: { groups: readonly ShortcutGroup[]; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const shown = findShortcuts(groups, query);
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet" aria-label="Keyboard shortcuts" initialFocus=".kd-keys-find">
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Keyboard shortcuts</h2>
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body">
          <input
            className="kd-keys-find"
            type="search"
            aria-label="Find a shortcut"
            placeholder="Find a shortcut"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {shown.length === 0 && <p className="kd-keys-note">No shortcut matches “{query.trim()}”.</p>}
          <div className="kd-keys">
            {shown.map((g) => (
              <section key={g.title} className="kd-keys-group" aria-label={g.title}>
                <h3 className="kd-keys-title">{g.title}</h3>
                <dl className="kd-keys-rows">
                  {g.rows.map((r) => (
                    <div key={`${r.keys} ${r.name}`} className="kd-keys-row">
                      <dt>{r.name}</dt>
                      <dd>
                        <Kbd keys={r.keys} />
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <p className="kd-keys-note">
            Single letters work only where they are shown, never while typing. Press ? anywhere to open this.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

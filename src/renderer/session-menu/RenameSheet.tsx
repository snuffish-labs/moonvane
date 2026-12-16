// Rename (⌘R, plan M2 SM3): the shown session's name in the sidebar, which main keeps across launches.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type FormEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * Mounted while open, so each open starts from the session's name. A blank name gives the session its folder's name
 * back; the sheet closes once main has the new name.
 */
export function RenameSheet(props: {
  /** The name the sidebar shows now. */
  name: string;
  /** The folder's name, which a blank name goes back to. */
  folder: string;
  rename: (title: string) => Promise<void>;
  onClose: () => void;
}) {
  const { name, folder, rename, onClose } = props;
  const [title, setTitle] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    rename(title).then(onClose, (err: unknown) => setError(`Couldn't rename the session: ${errorText(err)}`));
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet" aria-label="Rename the session" initialFocus=".kd-sheet-message">
        <form onSubmit={save}>
          <header className="kd-sheet-bar">
            <h2 className="kd-sheet-title">Rename the session</h2>
            <Button variant="quiet" kbd="Esc" onClick={onClose}>
              Cancel
            </Button>
          </header>
          <div className="kd-sheet-body">
            <label className="kd-sheet-field">
              <span className="kd-sheet-label">Name</span>
              <input
                className="kd-sheet-message"
                value={title}
                placeholder={folder}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <p className="kd-sheet-note">Leave it empty to name the session after its folder, {folder}.</p>
            {error && (
              <p className="kd-sheet-note kd-sheet-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <footer className="kd-sheet-actions">
            <Button variant="primary" type="submit" kbd="↵">
              Rename
            </Button>
          </footer>
        </form>
      </DialogContent>
    </Dialog>
  );
}

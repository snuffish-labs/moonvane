import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type FormEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";

/** The Rename sheet for a template (F2), as a session's: it closes once main has given the file its new name. */
export function RenameTemplate(props: { name: string; rename: (name: string) => Promise<void>; onClose: () => void }) {
  const { name, rename, onClose } = props;
  const [to, setTo] = useState(name);
  const [error, setError] = useState<string | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    rename(to).then(onClose, (err: unknown) => setError(`Couldn't rename the template: ${errorText(err)}`));
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet" aria-label="Rename the template" initialFocus=".kd-sheet-message">
        <form onSubmit={save}>
          <header className="kd-sheet-bar">
            <h2 className="kd-sheet-title">Rename the template</h2>
            <Button variant="quiet" kbd="Esc" onClick={onClose}>
              Cancel
            </Button>
          </header>
          <div className="kd-sheet-body">
            <label className="kd-sheet-field">
              <span className="kd-sheet-label">Name</span>
              <input
                className="kd-sheet-message"
                value={to}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => setTo(e.target.value)}
              />
            </label>
            <p className="kd-sheet-note">Its file is named after it, and Claude reads the name to know the template.</p>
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

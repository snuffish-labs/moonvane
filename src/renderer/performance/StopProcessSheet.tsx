// Confirmation sheet before stopping a session's child process (plan PG3).

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Button } from "../../ui/components/Button.js";

export interface StopTarget {
  /** Session link. */
  session: string;
  sessionName: string;
  pid: number;
  name: string;
}

export function StopProcessSheet(props: {
  target: StopTarget;
  stopping: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { target, stopping, onConfirm, onClose } = props;
  const title = `Stop ${target.name}?`;
  return (
    <Dialog open onOpenChange={(next) => !next && !stopping && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-performance-stop-sheet" aria-label={title}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="secondary" kbd="Esc" disabled={stopping} onClick={onClose}>
            Cancel
          </Button>
        </header>
        <div className="kd-sheet-body">
          <p className="kd-sheet-note">
            This sends <code>SIGTERM</code> to <b>{target.name}</b> (PID {target.pid}) in <b>{target.sessionName}</b>.
          </p>
          <p className="kd-sheet-note">
            Claude Code stays running in this session, and any work that process has not saved may be lost.
          </p>
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="secondary" disabled={stopping} onClick={onClose}>
            Keep running
          </Button>
          <Button variant="primary" disabled={stopping} onClick={onConfirm}>
            {stopping ? "Stopping…" : "Stop process"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

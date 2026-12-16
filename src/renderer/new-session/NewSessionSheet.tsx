import type { PermissionMode, RecentFolder } from "@kladler/core/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import "./new-session.css";

/** Projects that get a number key (1–4) in the sheet. */
const KEYED = 4;

/** The modes the sheet offers, with what each changes about approval cards; "user" is the user's own default. */
const MODES: { value: PermissionMode | "user"; label: string; note: string }[] = [
  { value: "user", label: "Your default", note: "The mode from your Claude Code settings." },
  { value: "default", label: "Ask first", note: "Every tool that changes something asks with an approval card." },
  {
    value: "acceptEdits",
    label: "Accept edits",
    note: "File edits run without an approval card. Other tools still ask.",
  },
  { value: "plan", label: "Plan only", note: "Claude plans and does not change files." },
  { value: "auto", label: "Auto", note: "A classifier approves most tools without a card. Only risky ones still ask." },
];

export type NewSessionProps = {
  open: boolean;
  /** Folders Claude Code worked in, newest first (`kladler.recentFolders()`). */
  recent: RecentFolder[];
  /** The system's folder picker (`kladler.pickFolder()`); null when the user cancels. */
  pickFolder: () => Promise<string | null>;
  /** Starts the session, in `mode` or (null) the user's default; a rejection is shown in the sheet, which stays open. */
  onStart: (cwd: string, firstMessage: string, mode: PermissionMode | null) => Promise<void>;
  onClose: () => void;
};

/**
 * The ⌘N sheet (plan step 5): pick a project, from the recent ones (1–4) or any folder, write the first message if
 * you like, and start (⌘↵). Klådler's window mounts it and owns ⌘N.
 */
export function NewSessionSheet({ open, recent, pickFolder, onStart, onClose }: NewSessionProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [mode, setMode] = useState<(typeof MODES)[number]>(MODES[0] as (typeof MODES)[number]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // A folder from the picker that isn't among the recent ones is listed first.
  const folders =
    picked && !recent.some((f) => f.path === picked) ? [{ path: picked, name: baseName(picked) }, ...recent] : recent;
  const cwd = picked ?? recent[0]?.path ?? null;

  const browse = async () => {
    const folder = await pickFolder();
    if (folder) setPicked(folder);
  };
  const start = async () => {
    if (!cwd || starting) return;
    setStarting(true);
    setError(null);
    try {
      await onStart(cwd, message.trim(), mode.value === "user" ? null : mode.value);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void start();
      return;
    }
    // Number keys pick a project, but never while typing the message.
    const n = Number(e.key);
    const folder = folders[n - 1];
    if (n >= 1 && n <= KEYED && folder && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      setPicked(folder.path);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet" aria-label="Start a session" onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Start a session</h2>
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body">
          <RadioGroup
            className="kd-projects"
            aria-label="Project"
            value={cwd}
            onValueChange={(value) => value && setPicked(value)}
          >
            {folders.map((f, i) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={f.path} className="kd-project">
                <Radio value={f.path} className="kd-project-radio" />
                <span className="kd-project-text">
                  <span className="kd-project-name">{f.name}</span>
                  <span className="kd-project-path">{f.path}</span>
                </span>
                {i < KEYED && <Kbd keys={String(i + 1)} />}
              </label>
            ))}
          </RadioGroup>
          {folders.length === 0 && <p className="kd-sheet-note">No recent projects yet. Choose a folder.</p>}
          <Button variant="secondary" onClick={() => void browse()}>
            Other folder…
          </Button>
          <label className="kd-sheet-field">
            <span className="kd-sheet-label">First message (optional)</span>
            <textarea
              className="kd-sheet-message"
              rows={4}
              placeholder="What should Claude work on?"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          <div className="kd-sheet-field">
            <span className="kd-sheet-label" id="kd-sheet-mode">
              Mode
            </span>
            <RadioGroup
              className="kd-segmented"
              aria-labelledby="kd-sheet-mode"
              value={mode.value}
              onValueChange={(value) => setMode(MODES.find((m) => m.value === value) ?? mode)}
            >
              {MODES.map((m) => (
                // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
                <label key={m.value} className="kd-segment">
                  <Radio value={m.value} className="kd-project-radio" />
                  {m.label}
                </label>
              ))}
            </RadioGroup>
            <p className="kd-sheet-note">{mode.note}</p>
          </div>
          {error && (
            <p className="kd-sheet-note kd-sheet-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="primary" kbd="⌘↵" disabled={!cwd || starting} onClick={() => void start()}>
            Start
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

/** The folder's last part, as Claude Code's history names it (`RecentFolder.name`). */
function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

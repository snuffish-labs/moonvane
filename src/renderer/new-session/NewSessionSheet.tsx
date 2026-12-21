import type { PermissionMode, RecentFolder } from "@moonvane/core/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type KeyboardEvent, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { isMac, modKey } from "../keys.js";
import { shortPath } from "../window/sessions.js";
import "./new-session.css";

/** Projects that get a number key (1–4) in the sheet. */
const KEYED = 4;

/**
 * Claude Code's modes, as board C-new offers them. Each says what it changes about approval cards on hover. With none
 * picked, the session starts in the mode from the user's Claude Code settings.
 */
export const MODES: { value: PermissionMode; label: string; note: string }[] = [
  { value: "default", label: "Default", note: "Every tool that changes something asks with an approval card." },
  {
    value: "acceptEdits",
    label: "Accept edits",
    note: "File edits run without an approval card. Other tools still ask.",
  },
  { value: "plan", label: "Plan", note: "Claude plans and does not change files." },
  { value: "auto", label: "Auto", note: "A classifier approves most tools without a card. Only risky ones still ask." },
];

/**
 * The models a session can start with, as Claude Code's aliases; null keeps the one from the user's settings, shown as the
 * model that is (`defaultModel`) once main knows.
 */
export const MODELS: { value: string | null; label: string }[] = [
  { value: null, label: "Default model" },
  { value: "opus", label: "Opus" },
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

const count = (n: number) => (n === 1 ? "1 session" : `${n} sessions`);

export type NewSessionProps = {
  open: boolean;
  /** Folders Claude Code worked in, newest first (`moonvane.recentFolders()`). */
  recent: RecentFolder[];
  /** The model a session starts on without a pick, in words (`moonvane.claudeDefaultModel()`); null while unknown. */
  defaultModel: string | null;
  /** The system's folder picker (`moonvane.pickFolder()`); null when the user cancels. */
  pickFolder: () => Promise<string | null>;
  /**
   * Starts the session, in `mode` or (null) the user's default, on `model` or (null) theirs; a rejection is shown in
   * the sheet, which stays open.
   */
  onStart: (cwd: string, firstMessage: string, mode: PermissionMode | null, model: string | null) => Promise<void>;
  onClose: () => void;
  /** macOS: shortcuts show ⌘; elsewhere Ctrl. Defaults to the current platform. */
  mac?: boolean;
};

/**
 * The ⌘N sheet (plan step 5, board C-new): pick a project, from the recent ones (1–4) or any folder (⌘O), write the
 * first message if you like, pick a mode and a model, and start (⌘↵). MoonVane's window mounts it and owns ⌘N.
 */
export function NewSessionSheet({
  open,
  recent,
  defaultModel,
  pickFolder,
  onStart,
  onClose,
  mac = isMac(),
}: NewSessionProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [mode, setMode] = useState<PermissionMode | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // A folder from the picker that isn't among the recent ones is listed first.
  const folders =
    picked && !recent.some((f) => f.path === picked)
      ? [{ path: picked, name: baseName(picked), sessions: 0 }, ...recent]
      : recent;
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
      await onStart(cwd, message.trim(), mode, model);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setStarting(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && (e.key === "Enter" || e.key === "o")) {
      e.preventDefault();
      void (e.key === "o" ? browse() : start());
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
      <DialogContent className="kd-sheet kd-new" aria-label="New session" onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">New session</h2>
          <button type="button" className="kd-new-close" aria-label="Close" onClick={onClose}>
            <Kbd keys="Esc" />
          </button>
        </header>
        <div className="kd-sheet-body">
          <span className="kd-new-caps" id="kd-new-project">
            Project
          </span>
          <RadioGroup
            className="kd-projects"
            aria-labelledby="kd-new-project"
            value={cwd}
            onValueChange={(value) => value && setPicked(value)}
          >
            {folders.map((f, i) => (
              // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
              <label key={f.path} className="kd-project">
                <Radio value={f.path} className="kd-project-radio" />
                {i < KEYED ? <Kbd keys={String(i + 1)} /> : <span className="kd-project-unkeyed" />}
                <span className="kd-project-name">{f.name}</span>
                <span className="kd-project-path">{shortPath(f.path)}</span>
                {f.sessions > 0 && <span className="kd-project-count">{count(f.sessions)}</span>}
              </label>
            ))}
          </RadioGroup>
          {folders.length === 0 && <p className="kd-sheet-note">No recent projects yet. Choose a folder.</p>}
          <button type="button" className="kd-new-browse" onClick={() => void browse()}>
            Choose another folder…
            <Kbd keys={modKey(mac, "O")} />
          </button>
          <label className="kd-sheet-field">
            <span className="kd-new-caps">First message</span>
            <textarea
              className="kd-sheet-message"
              rows={4}
              placeholder="What should Claude work on? (optional)"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </label>
          <div className="kd-new-pickers">
            <div className="kd-sheet-field">
              <span className="kd-new-caps" id="kd-new-mode">
                Mode
              </span>
              <RadioGroup
                className="kd-segmented kd-new-modes"
                aria-labelledby="kd-new-mode"
                value={mode}
                onValueChange={(value) => setMode(MODES.find((m) => m.value === value)?.value ?? mode)}
              >
                {MODES.map((m) => (
                  // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
                  <label key={m.value} className="kd-segment" title={m.note}>
                    <Radio value={m.value} className="kd-project-radio" />
                    {m.label}
                  </label>
                ))}
              </RadioGroup>
              {mode === null && (
                <p className="kd-sheet-note">Starts in your Claude Code settings' mode unless you pick one.</p>
              )}
            </div>
            <label className="kd-sheet-field">
              <span className="kd-new-caps">Model</span>
              <span className="kd-select">
                <select
                  className="kd-new-model"
                  value={model ?? ""}
                  onChange={(e) => setModel(MODELS.find((m) => (m.value ?? "") === e.target.value)?.value ?? null)}
                >
                  {MODELS.map((m) => (
                    <option key={m.label} value={m.value ?? ""}>
                      {m.value === null ? (defaultModel ?? m.label) : m.label}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          </div>
          {error && (
            <p className="kd-sheet-note kd-sheet-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="kd-sheet-actions kd-new-foot">
          <p className="kd-sheet-note">Trust prompt comes next if the folder has project hooks.</p>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!cwd || starting} onClick={() => void start()}>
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

import type { PermissionMode, RecentFolder } from "@moonvane/core/protocol";
import { type DragEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { Spark } from "../../ui/components/Spark.js";
import { modKey } from "../keys.js";
import { MODELS, MODES } from "../new-session/NewSessionSheet.js";
import { ageOf, folderName, shortPath } from "../window/sessions.js";

export type HomeProps = {
  /** ⌘ on a Mac, Ctrl elsewhere, for the key chips. */
  mac: boolean;
  /** Folders Claude Code worked in, newest first (`moonvane.recentFolders()`). */
  recent: RecentFolder[];
  now: number;
  /** The model a session starts on without a pick, in words (`moonvane.claudeDefaultModel()`); null while unknown. */
  defaultModel: string | null;
  /** The ⌘N sheet is open over home, so ⌘O is the sheet's. */
  covered: boolean;
  /** The system's folder picker; null when the user cancels. */
  pickFolder: () => Promise<string | null>;
  /**
   * Starts a session in `cwd` with the first message, in `mode` and on `model` or (null) the user's own; a rejection
   * is shown under the box.
   */
  onStart: (cwd: string, message: string, mode: PermissionMode | null, model: string | null) => Promise<void>;
  /**
   * Run as phases (plan M4, HO2b): a session in `cwd` on the folder's plan file's first phase not done, with the
   * message, if any, after the one naming the phase; a rejection is shown under the box.
   */
  onRunPlan: (cwd: string, message: string, mode: PermissionMode | null, model: string | null) => Promise<void>;
  /** "Resume a CLI session" (⇧⌘O): History, where every Claude Code session can be reopened. */
  onResume: () => void;
  /** Where a dropped folder is on disk (`moonvane.pathOf`); empty for one that isn't on this computer. */
  pathOf: (folder: File) => string;
};

/**
 * The composer's modes. "Default mode" is the user's Claude Code settings' mode, so Claude Code's own "default" (ask
 * for every change) is left to the ⌘N sheet, where two "Default" entries can't sit side by side.
 */
const HOME_MODES = MODES.filter((m) => m.value !== "default");

const FolderIcon = () => (
  <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-home-folder-icon">
    <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
  </svg>
);

/**
 * The home composer (plan 2b3, the canvas's First run): what Claude should work on, in which folder, and Start (⌘↵),
 * with the folders from the Claude Code history below. The window shows it whenever no session is open.
 */
export function Home(props: HomeProps) {
  const { mac, recent, now, defaultModel, covered, pickFolder, onStart, onRunPlan, onResume, pathOf } = props;
  const mod = mac ? "⌘" : "Ctrl";
  const [folder, setFolder] = useState<string | null>(null);
  const [mode, setMode] = useState<PermissionMode | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const ready = folder !== null && message.trim() !== "" && !starting;

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : String(err));
  const choose = () =>
    pickFolder().then((picked) => {
      if (picked) setFolder(picked);
    }, fail);
  const start = async (how = onStart) => {
    if (!(folder && !starting)) return;
    setStarting(true);
    setError(null);
    try {
      await how(folder, message.trim(), mode, model);
    } catch (err) {
      fail(err);
    } finally {
      setStarting(false);
    }
  };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const modKey = mac ? e.metaKey : e.ctrlKey;
      if (covered || !modKey || e.altKey || e.key.toLowerCase() !== "o") return;
      e.preventDefault();
      if (e.shiftKey) onResume();
      else void choose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    if (ready) void start();
  };

  // Start here: the folder becomes the composer's, and the message box is next.
  const startHere = (path: string) => {
    setFolder(path);
    box.current?.focus();
  };

  // A dropped folder becomes the composer's folder, so the message, mode and model still go with Start. Dropped text
  // is left to the box; stopPropagation keeps the window-wide drop handler from starting a session immediately.
  const dragOver = (e: DragEvent) => {
    e.preventDefault();
    if (Array.from(e.dataTransfer.types ?? []).includes("Files") || e.dataTransfer.files.length > 0) {
      e.stopPropagation();
    }
  };
  const drop = (e: DragEvent) => {
    const dropped = e.dataTransfer.files[0];
    if (!dropped) return;
    e.preventDefault();
    e.stopPropagation();
    const path = pathOf(dropped);
    if (path) setFolder(path);
    else setError("That isn't a folder on this computer.");
  };

  return (
    <section className="kd-home" aria-label="Home" onDragOver={dragOver} onDrop={drop}>
      <div className="kd-home-column">
        <div className="kd-home-head">
          <Spark size={56} label="MoonVane" />
          <h1 className="kd-home-title">What should Claude work on?</h1>
          <p className="kd-home-lede">
            Describe a task and pick a folder. Questions, approvals and screens land in Needs you.
          </p>
        </div>
        <div className="kd-home-box">
          <textarea
            ref={box}
            data-view-focus
            className="kd-home-message"
            aria-label="What should Claude work on?"
            placeholder="Describe a task, or paste an issue link…"
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <div className="kd-home-bar">
            <Button variant="secondary" kbd={`${mod}O`} title={folder ?? undefined} onClick={() => void choose()}>
              <FolderIcon />
              {folder ? folderName(folder) : "Choose folder…"}
            </Button>
            <span className="kd-select">
              <select
                className="kd-home-pick"
                aria-label="Mode"
                title="Default mode starts in your Claude Code settings' mode."
                value={mode ?? ""}
                onChange={(e) => setMode(HOME_MODES.find((m) => m.value === e.target.value)?.value ?? null)}
              >
                <option value="">Default mode</option>
                {HOME_MODES.map((m) => (
                  <option key={m.value} value={m.value} title={m.note}>
                    {m.label}
                  </option>
                ))}
              </select>
            </span>
            <span className="kd-select">
              <select
                className="kd-home-pick"
                aria-label="Model"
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
            <span className="kd-home-gap" />
            <Button
              variant="secondary"
              disabled={folder === null || starting}
              title="Runs the folder's docs/plan.md or plan.md one phase per session."
              onClick={() => void start(onRunPlan)}
            >
              Run as phases
            </Button>
            <Button variant="primary" kbd={`${mod}↵`} disabled={!ready} onClick={() => void start()}>
              Start
            </Button>
          </div>
        </div>
        {error && (
          <p className="kd-home-error" role="alert">
            {error}
          </p>
        )}
        {recent.length > 0 && (
          <section className="kd-home-folders" aria-labelledby="kd-home-folders">
            <div className="kd-home-folders-head">
              <h2 id="kd-home-folders" className="kd-home-caps">
                Folders from your Claude Code history
              </h2>
              <Button variant="quiet" kbd={modKey(mac, "O", true)} onClick={onResume}>
                Resume a CLI session…
              </Button>
            </div>
            {recent.map((f) => (
              <ContextMenu
                key={f.path}
                className="kd-home-folder-menu"
                top={{ kind: "none", label: f.path }}
                groups={[[{ label: "Start here", onSelect: () => startHere(f.path) }]]}
              >
                <button
                  type="button"
                  className="kd-home-folder"
                  title={f.path}
                  aria-pressed={folder === f.path}
                  onClick={() => startHere(f.path)}
                >
                  <FolderIcon />
                  <span className="kd-home-folder-name">{f.name}</span>
                  <span className="kd-home-folder-path">{shortPath(f.path)}</span>
                  <span className="kd-home-gap" />
                  <span className="kd-home-folder-age">{ageOf(Math.max(0, now - f.lastUsed))}</span>
                  <span className="kd-home-folder-start">Start here</span>
                </button>
              </ContextMenu>
            ))}
          </section>
        )}
        <p className="kd-home-also">Also: drop a folder here to start in it</p>
      </div>
    </section>
  );
}

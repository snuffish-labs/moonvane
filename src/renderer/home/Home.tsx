import type { RecentFolder } from "@kladler/core/protocol";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { ageOf, folderName, shortPath } from "../window/sessions.js";

export type HomeProps = {
  /** ⌘ on a Mac, Ctrl elsewhere, for the key chips. */
  mac: boolean;
  /** Folders Claude Code worked in, newest first (`kladler.recentFolders()`). */
  recent: RecentFolder[];
  now: number;
  /** The ⌘N sheet is open over home, so ⌘O is the sheet's. */
  covered: boolean;
  /** The system's folder picker; null when the user cancels. */
  pickFolder: () => Promise<string | null>;
  /** Starts a session in `cwd` with the first message; a rejection is shown under the box. */
  onStart: (cwd: string, message: string) => Promise<void>;
};

const FolderIcon = () => (
  <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-home-folder-icon">
    <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
  </svg>
);

/**
 * The home composer (plan 2b3, the canvas's First run): what Claude should work on, in which folder, and Start (⌘↵),
 * with the folders from the Claude Code history below. The window shows it whenever no session is open.
 */
export function Home({ mac, recent, now, covered, pickFolder, onStart }: HomeProps) {
  const mod = mac ? "⌘" : "Ctrl";
  const [folder, setFolder] = useState<string | null>(null);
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
  const start = async () => {
    if (!(ready && folder)) return;
    setStarting(true);
    setError(null);
    try {
      await onStart(folder, message.trim());
    } catch (err) {
      fail(err);
    } finally {
      setStarting(false);
    }
  };
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const modKey = mac ? e.metaKey : e.ctrlKey;
      if (covered || !modKey || e.shiftKey || e.altKey || e.key.toLowerCase() !== "o") return;
      e.preventDefault();
      void choose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
    e.preventDefault();
    void start();
  };

  return (
    <div className="kd-home">
      <div className="kd-home-column">
        <div className="kd-home-head">
          <Spark size={56} label="Klådler" />
          <h1 className="kd-home-title">What should Claude work on?</h1>
          <p className="kd-home-lede">
            Describe a task and pick a folder. Questions, approvals and screens land in Needs you.
          </p>
        </div>
        <div className="kd-home-box">
          <textarea
            ref={box}
            className="kd-home-message"
            aria-label="What should Claude work on?"
            placeholder="Describe a task…"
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
            <span className="kd-home-gap" />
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
            <h2 id="kd-home-folders" className="kd-home-caps">
              Folders from your Claude Code history
            </h2>
            {recent.map((f) => (
              <button
                key={f.path}
                type="button"
                className="kd-home-folder"
                aria-pressed={folder === f.path}
                onClick={() => {
                  setFolder(f.path);
                  box.current?.focus();
                }}
              >
                <FolderIcon />
                <span className="kd-home-folder-name">{f.name}</span>
                <span className="kd-home-folder-path">{shortPath(f.path)}</span>
                <span className="kd-home-gap" />
                <span className="kd-home-folder-path">{ageOf(Math.max(0, now - f.lastUsed))}</span>
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}

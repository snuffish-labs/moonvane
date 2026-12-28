// Settings › Accounts' GitHub (plan GH2, board GH-track): the GitHub CLI's sign-in, and how the last read went.

import type { GitHubState } from "@moonvane/github/protocol";
import { useEffect, useState } from "react";
import type { GitHubBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { TrackedRepositories } from "./TrackedRepositories.js";

const TICK_MS = 30_000;

function readNote(at: string, now: number): string {
  const minutes = Math.floor(Math.max(0, now - Date.parse(at)) / 60_000);
  return minutes === 0 ? "Synced just now." : `Synced ${minutes}m ago.`;
}

export function GitHubAccount({ gitHub, tracked }: { gitHub: GitHubBridge; tracked: Record<string, string> }) {
  const [state, setState] = useState<GitHubState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(
    () =>
      gitHub.onChange((next) => {
        setState(next);
        setNow(Date.now());
      }),
    [gitHub],
  );
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(tick);
  }, []);
  const act = (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    work()
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  if (state === null) return null;
  return (
    <>
      <div className="kd-settings-group">
        <h2 className="kd-settings-caps">GitHub</h2>
        {error && (
          <p className="kd-settings-error" role="alert">
            {error}
          </p>
        )}
        <div className="kd-settings-rows">
          {state.state === "off" ? (
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">GitHub CLI</span>
                <span className="kd-settings-note">
                  The account you signed in to with gh auth login. MoonVane asks it for the token each time, and reads
                  only the repositories you track.
                </span>
              </div>
              <Button variant="secondary" disabled={busy} onClick={() => act(gitHub.use)}>
                Use the GitHub CLI
              </Button>
            </div>
          ) : (
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">{state.read?.account.login ?? "GitHub CLI"}</span>
                <span className="kd-settings-note">
                  Signed in with the GitHub CLI, whose sign-in MoonVane uses.{" "}
                  {state.read ? readNote(state.read.at, now) : !state.error && "Asking GitHub who you are…"}
                </span>
              </div>
              <Button variant="secondary" disabled={busy} onClick={() => act(gitHub.stop)}>
                Stop using it
              </Button>
            </div>
          )}
          {state.state === "on" && state.error && (
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">Couldn't read GitHub</span>
                <span className="kd-settings-note kd-settings-error">{state.error}</span>
              </div>
              <Button variant="secondary" disabled={busy} onClick={() => act(gitHub.use)}>
                Try again
              </Button>
            </div>
          )}
          {state.state === "on" && state.read && state.read.missing.length > 0 && (
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">GitHub left something out</span>
                {state.read.missing.map((why) => (
                  <span key={why} className="kd-settings-note kd-settings-error">
                    {why}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {state.state === "on" && (
        <TrackedRepositories
          gitHub={gitHub}
          tracked={tracked}
          pulls={state.read?.pulls ?? {}}
          issues={state.read?.issues ?? []}
          now={now}
        />
      )}
    </>
  );
}

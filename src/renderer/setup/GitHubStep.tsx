// The guided start's step for GitHub: the GitHub CLI, its sign-in, and the repositories to track.

import type { GitHubState } from "@moonvane/github/protocol";
import { useState } from "react";
import type { GitHubBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { TrackedRepositories } from "../settings/TrackedRepositories.js";
import { Command, Row, SignInCommand } from "./parts.js";

/** "sam-l · 3 repositories tracked"; null while the sign-in doesn't work. */
export function gitHubWho(state: GitHubState | null, tracked: number): string | null {
  if (state?.state !== "on" || !state.read || state.error) return null;
  return `${state.read.account.login} · ${tracked === 1 ? "1 repository" : `${tracked} repositories`} tracked`;
}

/** GitHub's own page on installing the CLI. */
const Install = () => (
  <a className="kd-button" data-variant="secondary" href="https://cli.github.com" target="_blank" rel="noreferrer">
    Other ways to install it ↗
  </a>
);

export function GitHubStep(props: {
  gitHub: GitHubBridge;
  state: GitHubState;
  tracked: Record<string, string>;
  /** Whether the CLI is there. */
  found: boolean;
  mac: boolean;
  onLook: () => void;
}) {
  const { gitHub, state, tracked, found, onLook } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!found)
    return (
      <div className="kd-settings-rows">
        <Row how="failed" name="GitHub CLI">
          MoonVane can't find the GitHub CLI (gh) on this computer.
        </Row>
        {props.mac ? (
          <Command
            title="Install the GitHub CLI"
            note="With Homebrew, run this in a terminal. MoonVane looks again when you come back."
            command="brew install gh"
          >
            <Button variant="secondary" onClick={onLook}>
              Check again
            </Button>
          </Command>
        ) : (
          <div className="kd-settings-row">
            <span className="kd-settings-text kd-settings-note">
              Your system's package manager has it as gh. MoonVane looks again when you come back to this window.
            </span>
            <Button variant="secondary" onClick={onLook}>
              Check again
            </Button>
          </div>
        )}
        <div className="kd-settings-row">
          <Install />
        </div>
      </div>
    );
  const connect = () => {
    setBusy(true);
    setError(null);
    gitHub
      .use()
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  if (state.state === "on" && state.read && !state.error)
    return (
      <>
        <div className="kd-settings-rows">
          <Row how="done" name={state.read.account.login}>
            Signed in with the GitHub CLI
          </Row>
        </div>
        <TrackedRepositories
          gitHub={gitHub}
          tracked={tracked}
          pulls={state.read.pulls}
          issues={state.read.issues}
          now={Date.now()}
        />
      </>
    );
  const why = error ?? (state.state === "on" ? state.error : null);
  const asking = busy || (state.state === "on" && !why);
  return (
    <div className="kd-settings-rows">
      {why ? (
        <Row how="failed" name="Couldn't read GitHub">
          {why}
        </Row>
      ) : (
        <Row how="done" name="GitHub CLI">
          Found on this computer
        </Row>
      )}
      <SignInCommand tool="gh" title="1. Sign in to GitHub" command="gh auth login">
        Skip this if the GitHub CLI is signed in already.
      </SignInCommand>
      <div className="kd-settings-row">
        <div className="kd-settings-text">
          <span className="kd-settings-label">2. Let MoonVane use it</span>
          <span className="kd-settings-note">It then reads the repositories you pick, and no others.</span>
        </div>
        <Button variant="primary" disabled={asking} onClick={connect}>
          {asking ? "Asking GitHub…" : why ? "Try again" : "Connect GitHub"}
        </Button>
      </div>
    </div>
  );
}

// The guided start's step for Claude: Claude Code on this computer, and a subscription token for it.

import type { ClaudeAccount } from "@moonvane/core/env";
import { useState } from "react";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { Command, Row, SignInCommand } from "./parts.js";

/** "anna@example.com · Max". */
export function claudeWho({ email, subscriptionType: plan }: ClaudeAccount): string {
  return [email ?? "Claude subscription", plan && plan.charAt(0).toUpperCase() + plan.slice(1)]
    .filter(Boolean)
    .join(" · ");
}

export function ClaudeStep(props: {
  account: ClaudeAccountState | null;
  /** Where Claude Code is; null when it isn't there. */
  path: string | null;
  onLook: () => void;
  /** Checks the sign-in there is again. */
  onAsk: () => void;
  onAccount: (account: ClaudeAccountState) => void;
}) {
  const { account, path, onLook } = props;
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (path === null)
    return (
      <div className="kd-settings-rows">
        <Row how="failed" name="Claude Code">
          MoonVane can't find Claude Code on this computer.
        </Row>
        <Command
          title="Install Claude Code"
          note="Run this in a terminal. MoonVane looks again when you come back to this window."
          command="curl -fsSL https://claude.ai/install.sh | bash"
        >
          <Button variant="secondary" onClick={onLook}>
            Check again
          </Button>
        </Command>
      </div>
    );
  const save = () => {
    setBusy(true);
    setError(null);
    bridge()
      .settings.claude.setToken(token)
      .then(
        (next) => {
          setToken("");
          props.onAccount(next);
        },
        (err: unknown) => setError(errorText(err)),
      )
      .finally(() => setBusy(false));
  };
  const found = (
    <Row how="done" name="Claude Code found">
      {path}
    </Row>
  );
  if (account?.state === "signed-in")
    return (
      <div className="kd-settings-rows">
        {found}
        <Row how="done" name="Signed in">
          {claudeWho(account.account)}
        </Row>
      </div>
    );
  return (
    <div className="kd-settings-rows">
      {found}
      {account === null && (
        <div className="kd-settings-row">
          <span className="kd-settings-note">Checking whether you are signed in…</span>
        </div>
      )}
      {account?.state === "error" && (
        <div className="kd-setup-pair">
          <Row how="failed" name="The token MoonVane has doesn't work">
            {account.error}
          </Row>
          <Button variant="secondary" onClick={props.onAsk}>
            Try again
          </Button>
        </div>
      )}
      <SignInCommand tool="claude" title="1. Get a token" command="claude setup-token">
        Your browser opens. Sign in, and the token shows in the terminal.
      </SignInCommand>
      <form
        className="kd-setup-block"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="kd-settings-label" htmlFor="kd-setup-token">
          2. Paste it here
        </label>
        <span className="kd-settings-note">It is checked with Claude, then encrypted by your system's keychain.</span>
        <div className="kd-setup-line">
          <input
            id="kd-setup-token"
            className="kd-settings-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste the token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <Button variant="primary" type="submit" kbd="↵" disabled={busy || token.trim() === ""}>
            {busy ? "Checking…" : "Sign in"}
          </Button>
        </div>
        {error && (
          <span className="kd-settings-note kd-settings-error" role="alert">
            {error}
          </span>
        )}
      </form>
    </div>
  );
}

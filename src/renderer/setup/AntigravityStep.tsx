// The guided start's view for Antigravity: `agy` CLI availability and `agy auth login` guidance.

import type { ProviderStatus } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { Command, Row } from "./parts.js";

/** "Signed in · 0.4.2" or "Signed in". */
export function antigravityWho(status: ProviderStatus): string {
  return status.version ? `Signed in · ${status.version}` : "Signed in";
}

export function AntigravityStep(props: { status: ProviderStatus | null; onCheck: () => void }) {
  const { status, onCheck } = props;
  if (status === null) {
    return (
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <span className="kd-settings-note">Checking Antigravity CLI…</span>
        </div>
      </div>
    );
  }
  if (!status.installed) {
    return (
      <div className="kd-settings-rows">
        <Row how="failed" name="Antigravity CLI (agy)">
          {status.error ?? "MoonVane can't find agy on this computer."}
        </Row>
        <Command
          title="Install and sign in to Antigravity"
          note="Install the Antigravity CLI (`agy`), then sign in from a terminal. MoonVane checks again when you come back."
          command="agy auth login"
        >
          <Button variant="secondary" onClick={onCheck}>
            Check again
          </Button>
        </Command>
      </div>
    );
  }
  const found = (
    <Row how="done" name="Antigravity CLI found">
      {status.version ?? "agy"}
    </Row>
  );
  if (status.signedIn) {
    return (
      <div className="kd-settings-rows">
        {found}
        <Row how="done" name="Signed in">
          {antigravityWho(status)}
        </Row>
      </div>
    );
  }
  return (
    <div className="kd-settings-rows">
      {found}
      <Command
        title="Sign in to Antigravity"
        note="Run this in a terminal. MoonVane checks again when you come back to this window."
        command="agy auth login"
      >
        <Button variant="secondary" onClick={onCheck}>
          Check again
        </Button>
      </Command>
    </div>
  );
}

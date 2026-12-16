// Settings › Accounts (plan M3, R1): the Azure DevOps sign-in. Main checks and keeps it; this page sees who it is,
// never the token once it is sent.

import { useCallback, useEffect, useState } from "react";
import type { DevOpsBridge, DevOpsState } from "../../ipc.js";
import { Button } from "../../ui/components/Button.js";

const VIA = { token: "a personal access token", cli: "the Azure CLI" } as const;

export function Accounts({ devOps }: { devOps: DevOpsBridge }) {
  // null while Azure DevOps is asked who the sign-in is.
  const [state, setState] = useState<DevOpsState | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(() => {
    setState(null);
    devOps
      .account()
      .then(setState, (err: unknown) =>
        setState({ state: "error", via: null, error: err instanceof Error ? err.message : String(err) }),
      );
  }, [devOps]);
  useEffect(ask, [ask]);

  const act = (work: () => Promise<DevOpsState>) => {
    setBusy(true);
    setError(null);
    work()
      .then((next) => {
        setState(next);
        setToken("");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false));
  };
  const signOut = () => act(() => devOps.signOut().then(() => ({ state: "signed-out" }) as const));

  return (
    <>
      {error && (
        <p className="kd-settings-error" role="alert">
          {error}
        </p>
      )}
      <div className="kd-settings-group">
        <h2 className="kd-settings-caps">Azure DevOps</h2>
        <div className="kd-settings-rows">
          {state === null && (
            <div className="kd-settings-row">
              <span className="kd-settings-note">Asking Azure DevOps who you are…</span>
            </div>
          )}
          {state?.state === "signed-in" && (
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">{state.account.name}</span>
                <span className="kd-settings-note">
                  {state.account.email ? `${state.account.email}, signed in` : "Signed in"} with {VIA[state.via]}
                </span>
              </div>
              <Button variant="secondary" disabled={busy} onClick={signOut}>
                Sign out
              </Button>
            </div>
          )}
          {state?.state === "error" && (
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">
                  {state.via ? `Can't sign in with ${VIA[state.via]}` : "Can't read the kept sign-in"}
                </span>
                <span className="kd-settings-note kd-settings-error">{state.error}</span>
              </div>
              <Button variant="secondary" disabled={busy} onClick={ask}>
                Try again
              </Button>
              <Button variant="secondary" disabled={busy} onClick={signOut}>
                Sign out
              </Button>
            </div>
          )}
          {state?.state === "signed-out" && (
            <>
              <div className="kd-settings-row">
                <span className="kd-settings-note">
                  Sign in to see your teammates' pull requests. Klådler only reads; nothing reaches Azure DevOps unless
                  you post it.
                </span>
              </div>
              <form
                className="kd-settings-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  act(() => devOps.signIn({ kind: "token", token }));
                }}
              >
                <div className="kd-settings-text">
                  <label className="kd-settings-label" htmlFor="kd-devops-token">
                    Personal access token
                  </label>
                  <span className="kd-settings-note">
                    Made for All accessible organizations, with Code (Read) and Build (Read). Your system's keychain
                    encrypts it.
                  </span>
                </div>
                <input
                  id="kd-devops-token"
                  className="kd-settings-token"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                />
                <Button variant="primary" type="submit" disabled={busy || token.trim() === ""}>
                  Sign in
                </Button>
              </form>
              <div className="kd-settings-row">
                <div className="kd-settings-text">
                  <span className="kd-settings-label">Azure CLI</span>
                  <span className="kd-settings-note">
                    The account you signed in to with az login. Klådler asks it for a fresh token each time.
                  </span>
                </div>
                <Button variant="secondary" disabled={busy} onClick={() => act(() => devOps.signIn({ kind: "cli" }))}>
                  Use the Azure CLI
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
      {state?.state === "signed-in" && (
        <div className="kd-settings-group">
          <h2 className="kd-settings-caps">Organizations</h2>
          <div className="kd-settings-rows">
            {state.account.organizations.length === 0 && (
              <div className="kd-settings-row">
                <span className="kd-settings-note">This account isn't a member of any organization.</span>
              </div>
            )}
            {state.account.organizations.map((org) => (
              <div key={org} className="kd-settings-row">
                <code className="kd-settings-rule">{org}</code>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

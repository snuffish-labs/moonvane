// Settings › Accounts: the Claude subscription token, the Azure DevOps sign-in and GitHub. Main checks and keeps the
// first two and asks the GitHub CLI for the third; this page sees who each signs in as, never a token once it is sent.

import type {
  DevOpsState,
  DevOpsSyncNote,
  InboxRepo,
  RightState,
  Team,
  TokenRights,
} from "@moonvane/azure-devops/protocol";
import type { ProviderId } from "@moonvane/core/protocol";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import type {
  ClaudeAccountBridge,
  DevOpsBridge,
  GitHubBridge,
  ProviderStatus,
  ProvidersBridge,
  SettingsBridge,
} from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { timeOfDay } from "../clock.js";
import { errorText } from "../error-text.js";
import { GitHubAccount } from "./GitHubAccount.js";
import { TeamList, TeamRow } from "./TeamPicker.js";

const VIA = { token: "a personal access token", cli: "the Azure CLI" } as const;

function claudeNote(state: Extract<ClaudeAccountState, { state: "signed-in" }>): string {
  const where = state.via === "keychain" ? "saved in your keychain" : "read from ~/.claude/settings.api-key.json";
  const plan =
    state.account.subscriptionType && state.account.subscriptionType.length > 0
      ? state.account.subscriptionType.charAt(0).toUpperCase() + state.account.subscriptionType.slice(1)
      : null;
  const details = [plan, state.account.organization].filter((s): s is string => typeof s === "string" && s.length > 0);
  if (details.length === 0) return where.charAt(0).toUpperCase() + where.slice(1);
  return `${details.join(" · ")}, ${where}`;
}

function claudeErrorTitle(via: "keychain" | "file" | null): string {
  if (via === "keychain") return "Can't sign in with your saved token";
  if (via === "file") return "Can't sign in with ~/.claude/settings.api-key.json";
  return "Can't read the saved token";
}

function ClaudeTokenForm({
  token,
  busy,
  onChange,
  onSubmit,
}: {
  token: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <form
      className="kd-settings-row"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="kd-settings-text">
        <label className="kd-settings-label" htmlFor="kd-claude-token">
          Subscription token
        </label>
        <span className="kd-settings-note">
          From <code className="kd-settings-file">claude setup-token</code>. Your system's keychain encrypts it.
        </span>
      </div>
      <input
        id="kd-claude-token"
        className="kd-settings-token"
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={token}
        onChange={(e) => onChange(e.target.value)}
      />
      <Button variant="primary" type="submit" disabled={busy || token.trim() === ""}>
        {busy ? "Checking…" : "Save token"}
      </Button>
    </form>
  );
}

function ClaudeToken({ claude }: { claude: ClaudeAccountBridge }) {
  const [state, setState] = useState<ClaudeAccountState | null>(null);
  const [token, setToken] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = useCallback(() => {
    setState(null);
    claude.account().then(setState, (err: unknown) => setState({ state: "error", via: null, error: errorText(err) }));
  }, [claude]);
  useEffect(ask, [ask]);

  const act = (work: () => Promise<ClaudeAccountState>) => {
    setBusy(true);
    setError(null);
    work()
      .then((next) => {
        setState(next);
        setToken("");
        setEditing(false);
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  const save = () => act(() => claude.setToken(token));
  const clear = () => act(() => claude.clearToken());

  return (
    <>
      {error && (
        <div className="kd-settings-row">
          <span className="kd-settings-note kd-settings-error" role="alert">
            {error}
          </span>
        </div>
      )}
      {state === null && (
        <div className="kd-settings-row">
          <span className="kd-settings-note">Checking Claude sign-in…</span>
        </div>
      )}
      {state?.state === "signed-in" && (
        <>
          <div className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{state.account.email ?? "Claude subscription"}</span>
              <span className="kd-settings-note">{claudeNote(state)}</span>
            </div>
            <span className="kd-settings-buttons">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setEditing((open) => !open);
                }}
              >
                {editing ? "Cancel" : state.via === "keychain" ? "Replace token" : "Save in keychain"}
              </Button>
              {state.via === "keychain" && (
                <Button variant="secondary" disabled={busy} onClick={clear}>
                  Remove token
                </Button>
              )}
            </span>
          </div>
          {editing && <ClaudeTokenForm token={token} busy={busy} onChange={setToken} onSubmit={save} />}
        </>
      )}
      {state?.state === "error" && (
        <>
          <div className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{claudeErrorTitle(state.via)}</span>
              <span className="kd-settings-note kd-settings-error">{state.error}</span>
            </div>
            <span className="kd-settings-buttons">
              <Button variant="secondary" disabled={busy} onClick={ask}>
                Try again
              </Button>
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  setError(null);
                  setEditing((open) => !open);
                }}
              >
                {editing ? "Cancel" : "Replace token"}
              </Button>
              {state.via !== "file" && (
                <Button variant="secondary" disabled={busy} onClick={clear}>
                  Remove token
                </Button>
              )}
            </span>
          </div>
          {editing && <ClaudeTokenForm token={token} busy={busy} onChange={setToken} onSubmit={save} />}
        </>
      )}
      {state?.state === "signed-out" && (
        <>
          <div className="kd-settings-row">
            <span className="kd-settings-note">
              Sessions use your Claude subscription, not an API key. Run{" "}
              <code className="kd-settings-file">claude setup-token</code> in a terminal and paste the token here.
            </span>
          </div>
          <ClaudeTokenForm token={token} busy={busy} onChange={setToken} onSubmit={save} />
        </>
      )}
    </>
  );
}

/** What the login's row or the connectors' has heard: nothing yet, its answer, or why there is none. */
type Heard<T> = { value: T } | { error: string } | null;

/** Asks `ask` as the row shows, and again when told to. */
function useHeard<T>(ask: () => Promise<T>): [Heard<T>, () => void] {
  const [heard, setHeard] = useState<Heard<T>>(null);
  const again = useCallback(() => {
    setHeard(null);
    ask().then(
      (value) => setHeard({ value }),
      (err: unknown) => setHeard({ error: errorText(err) }),
    );
  }, [ask]);
  useEffect(again, [again]);
  return [heard, again];
}

function ClaudeLogin({ claude }: { claude: ClaudeAccountBridge }) {
  const [login, again] = useHeard(claude.checkLogin);
  const failed = login !== null && "error" in login;
  return (
    <>
      <div className="kd-settings-row">
        <div className="kd-settings-text">
          <span className="kd-settings-label">Claude Code's login</span>
          <span className={failed ? "kd-settings-note kd-settings-error" : "kd-settings-note"}>
            {failed
              ? login.error
              : `${login ? "Signed in with your subscription. " : ""}MoonVane never reads or keeps the login; Claude Code does.`}
          </span>
        </div>
        {failed ? (
          <Button variant="secondary" onClick={again}>
            Try again
          </Button>
        ) : (
          <span className="kd-settings-state" role="status">
            {login && <StatusRing state="done" size={14} />}
            {login ? "Works" : "Checking…"}
          </span>
        )}
      </div>
      {login && !failed && <Connectors claude={claude} />}
    </>
  );
}

function Connectors({ claude }: { claude: ClaudeAccountBridge }) {
  const [count, again] = useHeard(claude.connectors);
  const failed = count !== null && "error" in count;
  // Claude Code also lists none when it couldn't get them, and doesn't say which it was.
  const none = count !== null && "value" in count && count.value === 0;
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label">Your claude.ai connectors</span>
        <span className={failed ? "kd-settings-note kd-settings-error" : "kd-settings-note"}>
          {failed
            ? count.error
            : none
              ? "Claude Code found none. If you have some on claude.ai, try again in a while."
              : "Come with that login. Pick which ones a session gets in its list of MCP servers."}
        </span>
      </div>
      {failed || none ? (
        <Button variant="secondary" onClick={again}>
          Try again
        </Button>
      ) : (
        <span className="kd-settings-note" role="status">
          {count === null ? "Looking…" : count.value === 1 ? "1 connector" : `${count.value} connectors`}
        </span>
      )}
    </div>
  );
}

/** What sessions sign in with (board SE-login), then the sign-in you picked. */
function ClaudeAccountSection({ claude, claudeLogin, onClaudeLogin }: ClaudeSignIn) {
  const [error, setError] = useState<string | null>(null);
  const pick = (on: boolean) => {
    setError(null);
    onClaudeLogin(on).catch((err: unknown) => setError(errorText(err)));
  };
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Claude</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label" id="kd-claude-signs-in">
              Sessions sign in with
            </span>
            <span className="kd-settings-note">
              A new session uses it. Those that run keep what they started with.
              {!claudeLogin && " Your claude.ai connectors come only with Claude Code's login."}
            </span>
            {error && (
              <span className="kd-settings-note kd-settings-error" role="alert">
                {error}
              </span>
            )}
          </div>
          <RadioGroup
            className="kd-segmented"
            aria-labelledby="kd-claude-signs-in"
            value={claudeLogin ? "login" : "token"}
            onValueChange={(v) => pick(v === "login")}
          >
            {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
            <label className="kd-segment">
              <Radio value="token" className="kd-sr-only" />
              MoonVane's token
            </label>
            {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
            <label className="kd-segment">
              <Radio value="login" className="kd-sr-only" />
              Claude Code's login
            </label>
          </RadioGroup>
        </div>
        {claudeLogin ? <ClaudeLogin claude={claude} /> : <ClaudeToken claude={claude} />}
      </div>
    </div>
  );
}

/** The team followed, unless it is in an organization this sign-in doesn't reach. */
const followedWith = (state: DevOpsState | null, team: Team | null) =>
  state?.state === "signed-in" && team && state.account.organizations.includes(team.organization) ? team : null;

/** The rows a token is typed in, to sign in or in place of one that no longer works. */
function TokenRows(props: {
  organization: string;
  onOrganization: (name: string) => void;
  busy: boolean;
  onSignIn: (token: string) => void;
}) {
  const { organization, onOrganization, busy, onSignIn } = props;
  const [token, setToken] = useState("");
  return (
    <>
      <div className="kd-settings-row">
        <div className="kd-settings-text">
          <label className="kd-settings-label" htmlFor="kd-devops-organization">
            Organization
          </label>
          <span className="kd-settings-note">Its name, as in dev.azure.com/name.</span>
        </div>
        <input
          id="kd-devops-organization"
          form="kd-devops-sign-in"
          className="kd-settings-token"
          autoComplete="off"
          spellCheck={false}
          value={organization}
          onChange={(e) => onOrganization(e.target.value)}
        />
      </div>
      <form
        id="kd-devops-sign-in"
        className="kd-settings-row"
        onSubmit={(e) => {
          e.preventDefault();
          onSignIn(token);
        }}
      >
        <div className="kd-settings-text">
          <label className="kd-settings-label" htmlFor="kd-devops-token">
            Personal access token
          </label>
          <span className="kd-settings-note">
            Made for that organization, with the rights below. Your system's keychain encrypts it.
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
        <Button variant="primary" type="submit" disabled={busy || token.trim() === "" || organization.trim() === ""}>
          Sign in
        </Button>
      </form>
    </>
  );
}

/** A kept sign-in that no longer works. `children` take a new token in its place, which keeps what was read. */
function Failed(props: {
  state: Extract<DevOpsState, { state: "error" }>;
  busy: boolean;
  onAsk: () => void;
  onSignOut: () => void;
  /** Opens or closes the rows for a new token. */
  onReplace: () => void;
  children: ReactNode;
}) {
  const { state, busy, onAsk, onSignOut, onReplace, children } = props;
  const [replacing, setReplacing] = useState(false);
  return (
    <>
      <div className="kd-settings-row">
        <div className="kd-settings-text">
          <span className="kd-settings-label">
            {state.via ? `Can't sign in with ${VIA[state.via]}` : "Can't read the kept sign-in"}
          </span>
          <span className="kd-settings-note kd-settings-error">{state.error}</span>
        </div>
        <Button variant="secondary" disabled={busy} onClick={onAsk}>
          Try again
        </Button>
        <Button variant="secondary" disabled={busy} onClick={onSignOut}>
          Sign out
        </Button>
        {state.via === "token" && (
          <Button
            variant={replacing ? "secondary" : "primary"}
            disabled={busy}
            onClick={() => {
              onReplace();
              setReplacing((open) => !open);
            }}
          >
            {replacing ? "Cancel" : "Replace token"}
          </Button>
        )}
      </div>
      {replacing && children}
    </>
  );
}

/** What a sign-out would drop: the changes you approved that haven't gone out. */
function WaitingRow({
  waiting,
  busy,
  onKeep,
  onDrop,
}: {
  waiting: number;
  busy: boolean;
  onKeep: () => void;
  onDrop: () => void;
}) {
  const them = waiting === 1 ? "it" : "them";
  return (
    <div className="kd-settings-row" role="alert">
      <div className="kd-settings-text">
        <span className="kd-settings-label">
          {waiting === 1 ? "1 change still waits" : `${waiting} changes still wait`} to go out
        </span>
        <span className="kd-settings-note">
          You approved {them} for work items while offline. Signing out drops {them}.
        </span>
      </div>
      <Button variant="secondary" disabled={busy} onClick={onKeep}>
        Stay signed in
      </Button>
      <Button variant="secondary" disabled={busy} onClick={onDrop}>
        Sign out and drop {them}
      </Button>
    </div>
  );
}

type Following = {
  /** The team whose sprint you follow, and what follows another. */
  team: Team | null;
  follow: (team: Team) => Promise<void>;
};

/** Default AI provider for new sessions and background reads (Direction A, Settings › Accounts). */
function DefaultProviderSection({
  defaultProvider,
  onDefaultProvider,
}: {
  defaultProvider: ProviderId;
  onDefaultProvider: (provider: ProviderId) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const pick = (value: string | null) => {
    if (value !== "claude" && value !== "antigravity") return;
    setError(null);
    onDefaultProvider(value).catch((err: unknown) => setError(errorText(err)));
  };
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Default provider</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label" id="kd-default-provider">
              New sessions start with
            </span>
            <span className="kd-settings-note">
              Also used for background reads like PR first reads and plan drafts. You can still switch per session.
            </span>
            {error && (
              <span className="kd-settings-note kd-settings-error" role="alert">
                {error}
              </span>
            )}
          </div>
          <RadioGroup
            className="kd-segmented"
            aria-labelledby="kd-default-provider"
            value={defaultProvider}
            onValueChange={pick}
          >
            {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
            <label className="kd-segment">
              <Radio value="claude" className="kd-sr-only" />
              Claude
            </label>
            {/* biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names. */}
            <label className="kd-segment">
              <Radio value="antigravity" className="kd-sr-only" />
              Antigravity
            </label>
          </RadioGroup>
        </div>
      </div>
    </div>
  );
}

function antigravityNote(heard: Heard<ProviderStatus | null>): ReactNode {
  if (heard === null) return "Checking Antigravity CLI…";
  if ("error" in heard) return heard.error;
  const agy = heard.value;
  if (!agy || !agy.installed) {
    return (
      <>
        Antigravity CLI (<code className="kd-settings-file">agy</code>) wasn't found on this computer. Install{" "}
        <code className="kd-settings-file">agy</code> and run <code className="kd-settings-file">agy auth login</code>{" "}
        in a terminal to use Antigravity sessions.
      </>
    );
  }
  if (!agy.signedIn) {
    return (
      <>
        {agy.version ? `Antigravity CLI ${agy.version} found, but not signed in. ` : "Not signed in. "}
        Run <code className="kd-settings-file">agy auth login</code> in a terminal, then check again.
      </>
    );
  }
  const version = agy.version ? ` (${agy.version})` : "";
  return `Signed in via Antigravity CLI${version}. MoonVane talks to agy over ACP and never reads your login.`;
}

/** Antigravity CLI (`agy`) availability and sign-in guidance under Settings › Accounts (Direction A). */
function AntigravityAccountSection({ providers }: { providers: ProvidersBridge }) {
  const ask = useCallback(
    () => providers.status().then((list) => list.find((p) => p.id === "antigravity") ?? null),
    [providers],
  );
  const [heard, again] = useHeard(ask);
  const failed = heard !== null && "error" in heard;
  const ready =
    heard !== null && "value" in heard && heard.value !== null && heard.value.installed && heard.value.signedIn;
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Antigravity</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">Antigravity CLI (agy)</span>
            <span className={failed ? "kd-settings-note kd-settings-error" : "kd-settings-note"}>
              {antigravityNote(heard)}
            </span>
          </div>
          <span className="kd-settings-buttons">
            {ready && (
              <span className="kd-settings-state" role="status">
                <StatusRing state="done" size={14} />
                Works
              </span>
            )}
            {heard === null ? (
              <span className="kd-settings-state" role="status">
                Checking…
              </span>
            ) : (
              <Button variant="secondary" onClick={again}>
                Check again
              </Button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}

type ProviderAccount = {
  defaultProvider: ProviderId;
  onDefaultProvider: (provider: ProviderId) => Promise<void>;
  providers: ProvidersBridge;
};

type ClaudeSignIn = {
  claude: ClaudeAccountBridge;
  /** Sessions sign in with Claude Code's own login, not with MoonVane's token. */
  claudeLogin: boolean;
  onClaudeLogin: (on: boolean) => Promise<void>;
};

export function Accounts({
  defaultProvider,
  onDefaultProvider,
  providers,
  claude,
  claudeLogin,
  onClaudeLogin,
  gitHub,
  tracked,
  ...azure
}: Following &
  ProviderAccount &
  ClaudeSignIn & {
    devOps: DevOpsBridge;
    gitHub: GitHubBridge;
    /** The GitHub repositories you track, by id, each with its name. */
    tracked: Record<string, string>;
  }) {
  return (
    <>
      <DefaultProviderSection defaultProvider={defaultProvider} onDefaultProvider={onDefaultProvider} />
      <ClaudeAccountSection claude={claude} claudeLogin={claudeLogin} onClaudeLogin={onClaudeLogin} />
      <AntigravityAccountSection providers={providers} />
      <DevOpsAccount {...azure} />
      <GitHubAccount gitHub={gitHub} tracked={tracked} />
    </>
  );
}

/** Azure DevOps' part of Accounts, which is also the guided start's step for it (src/renderer/setup). */
export function DevOpsAccount({
  devOps,
  team,
  follow,
  onState,
  children,
}: Following & {
  devOps: DevOpsBridge;
  /** Hears each state it shows; null while Azure DevOps is asked. */
  onState?: (state: DevOpsState | null) => void;
  /** Stands right under the ways to sign in. */
  children?: ReactNode;
}) {
  // null while Azure DevOps is asked who the sign-in is.
  const [state, setState] = useState<DevOpsState | null>(null);
  const [organization, setOrganization] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const account = useCallback(
    () =>
      devOps.account().catch(
        (err: unknown): DevOpsState => ({
          state: "error",
          via: null,
          error: errorText(err),
        }),
      ),
    [devOps],
  );
  const ask = useCallback(() => {
    setState(null);
    setError(null);
    void account().then(setState);
  }, [account]);
  useEffect(ask, [ask]);
  useEffect(() => {
    onState?.(state);
  }, [onState, state]);
  const signedIn = state?.state === "signed-in";
  // DevOps' Sign in brings an open Settings forward: a sign-in that ran out since then shows, with what to do.
  useEffect(() => {
    if (!signedIn || busy) return;
    let current = true;
    const onFocus = () => void account().then((next) => current && setState(next));
    window.addEventListener("focus", onFocus);
    return () => {
      current = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [signedIn, busy, account]);

  /** How many changes stopped a sign-out. */
  const [waiting, setWaiting] = useState(0);
  const act = (work: () => Promise<DevOpsState>) => {
    setWaiting(0);
    setBusy(true);
    setError(null);
    work()
      .then(setState)
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  const followed = followedWith(state, team);
  const signOut = (drops: number) =>
    act(async () => {
      const waits = await devOps.signOut(drops);
      setWaiting(waits);
      return waits > 0 && state ? state : { state: "signed-out" };
    });

  const tokenRows = (
    <TokenRows
      organization={organization}
      onOrganization={setOrganization}
      busy={busy}
      onSignIn={(token) => act(() => devOps.signIn({ kind: "token", token, organization }))}
    />
  );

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
              <Button variant="secondary" disabled={busy} onClick={() => signOut(0)}>
                Sign out
              </Button>
            </div>
          )}
          {state?.state === "signed-in" && state.stops && (
            <div className="kd-settings-row">
              <div className="kd-settings-text">
                <span className="kd-settings-label">This token stops working on 27 January 2027</span>
                <span className="kd-settings-note">
                  It is for All accessible organizations, and Microsoft stops those. Sign out, then sign in with a token
                  for one organization.
                </span>
              </div>
            </div>
          )}
          {waiting > 0 && (
            <WaitingRow waiting={waiting} busy={busy} onKeep={() => setWaiting(0)} onDrop={() => signOut(waiting)} />
          )}
          {state?.state === "signed-in" && <SyncRow sync={state.sync} />}
          {state?.state === "signed-in" && (
            <TeamRow team={followed} picking={picking} onChange={() => setPicking((open) => !open)} />
          )}
          {state?.state === "error" && (
            <Failed state={state} busy={busy} onAsk={ask} onSignOut={() => signOut(0)} onReplace={() => setError(null)}>
              {tokenRows}
            </Failed>
          )}
          {state?.state === "signed-out" && (
            <>
              <div className="kd-settings-row">
                <span className="kd-settings-note">
                  Sign in to see your work and your teammates' pull requests. MoonVane only reads; nothing reaches Azure
                  DevOps unless you post it.
                </span>
              </div>
              {tokenRows}
              <div className="kd-settings-row">
                <div className="kd-settings-text">
                  <span className="kd-settings-label">Azure CLI</span>
                  <span className="kd-settings-note">
                    The account you signed in to with az login. MoonVane asks it for a fresh token each time.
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
      {children}
      {state?.state === "signed-in" && (
        <TeamList
          open={picking || !followed}
          read={devOps.teams}
          onFollow={(next) => follow(next).then(() => setPicking(false))}
        />
      )}
      <TokenNeeds state={state} typed={organization.trim()} />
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

const RIGHTS: [keyof TokenRights, string, string][] = [
  ["workItems", "Your work and replies, and items on pull requests", "Work Items (Read & write)"],
  ["teams", "Projects and your teams", "Project and Team (Read)"],
  ["builds", "Builds on pull requests", "Build (Read)"],
  ["code", "Pull requests, and posting to them", "Code (Read & write)"],
  ["identity", "Pull requests that ask your team", "Identity (Read)"],
];

const RIGHT_STATE: Record<RightState, string> = { has: "✓ Has it", missing: "✗ Missing", unknown: "Couldn't check" };

/** What a token is for, right by right, and which of them the signed-in one has. `typed` is the organization in the form. */
function TokenNeeds({ state, typed }: { state: DevOpsState | null; typed: string }) {
  const signedIn = state?.state === "signed-in" ? state : null;
  const rights = signedIn?.rights ?? null;
  const asked = state?.state === "signed-out" || (state?.state === "error" && state.via === "token");
  if (!asked && !rights) return null;
  const organization = signedIn?.account.organizations[0] ?? typed;
  // Only reading is tried, so nothing is said about writing until a post.
  const stateOf = (right: keyof TokenRights) => {
    if (!rights) return "Needed";
    return (right === "code" || right === "workItems") && rights[right] === "has"
      ? "✓ Can read"
      : RIGHT_STATE[rights[right]];
  };
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">What the token needs</h2>
      <div className="kd-settings-rows">
        <ul className="kd-settings-rights">
          {RIGHTS.map(([right, what, name]) => (
            <li key={right}>
              <span className="kd-settings-label">{what}</span>
              <code className="kd-settings-rule">{name}</code>
              <span className="kd-settings-note" data-right={rights?.[right]}>
                {stateOf(right)}
              </span>
            </li>
          ))}
        </ul>
        <div className="kd-settings-row">
          <span className="kd-settings-text kd-settings-note">
            Signing in needs Project and Team. Without another right, that part is off and says so. Writing is checked
            when you post.
          </span>
          {organization !== "" && (
            <a
              className="kd-button"
              data-variant="secondary"
              href={`https://dev.azure.com/${encodeURIComponent(organization)}/_usersSettings/tokens`}
              target="_blank"
              rel="noreferrer"
            >
              Make a token ↗
            </a>
          )}
        </div>
      </div>
    </div>
  );
}

/** How the last sync of pull requests went. */
function SyncRow({ sync }: { sync: DevOpsSyncNote | null }) {
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label">Pull requests</span>
        {sync === null && <span className="kd-settings-note">Not synced yet. MoonVane syncs every 5 minutes.</span>}
        {sync && "error" in sync && <span className="kd-settings-note kd-settings-error">{sync.error}</span>}
        {sync && "at" in sync && (
          <span className="kd-settings-note">
            {sync.pulls === 1 ? "1 open pull request" : `${sync.pulls} open pull requests`} where you review or are the
            author. Synced at {timeOfDay(new Date(sync.at))}.
          </span>
        )}
        {sync &&
          "at" in sync &&
          sync.failures.map((f) => (
            <span key={f.organization} className="kd-settings-note kd-settings-error">
              {f.organization}: {f.error}
            </span>
          ))}
      </div>
    </div>
  );
}

/** Claude Code's page on what is sent to Anthropic and how it is kept, for both kinds of Claude account. */
const DATA_TERMS = "https://code.claude.com/docs/en/data-usage";

/** What Accounts' Per-repo opt out and Local checkouts ask main. */
export type OptOut = Pick<
  SettingsBridge,
  "repos" | "neverRead" | "readAgain" | "pickRepoCheckout" | "clearRepoCheckout"
>;

/**
 * Settings › Accounts' "Local checkouts" (issue 543, decision 0025): a local folder for each Azure DevOps repository,
 * so pull request diff headers, threads and comments open files in Antigravity.
 */
export function LocalCheckouts({
  repoCheckouts,
  optOut,
  shownError,
}: {
  repoCheckouts: Record<string, string>;
  optOut: OptOut;
  shownError: (work: Promise<void>) => void;
}) {
  const [repos, setRepos] = useState<InboxRepo[]>([]);
  const [unread, setUnread] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    optOut.repos().then(
      (list) => {
        if (active) setRepos(list);
      },
      (err: unknown) => {
        if (active) setUnread(errorText(err));
      },
    );
    return () => {
      active = false;
    };
  }, [optOut]);

  const names = new Map(repos.map((r) => [r.key, r.name]));
  const items = [...new Set([...repos.map((r) => r.key), ...Object.keys(repoCheckouts)])]
    .map((key) => ({
      key,
      name: names.get(key) ?? key,
      folder: Object.hasOwn(repoCheckouts, key) ? (repoCheckouts[key] ?? null) : null,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Local checkouts</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">Open PR files in Antigravity</span>
            <span className="kd-settings-note">
              Pick your local checkout for each Azure DevOps repository so pull request file paths open in Antigravity.
            </span>
          </div>
        </div>
        {unread && (
          <div className="kd-settings-row">
            <span className="kd-settings-note kd-settings-error" role="alert">
              {unread}
            </span>
          </div>
        )}
        {items.length === 0 && !unread && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">
              No repositories synced yet. Repos show here once the pull request inbox has synced them.
            </span>
          </div>
        )}
        {items.map(({ key, name, folder }) => (
          <div key={key} className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{name}</span>
              <span className="kd-settings-note">
                {folder ? <code className="kd-settings-file">{folder}</code> : "No local checkout set"}
              </span>
            </div>
            <span className="kd-settings-buttons">
              <Button
                variant="secondary"
                aria-label={folder ? `Change checkout for ${name}` : `Choose checkout for ${name}`}
                onClick={() => shownError(optOut.pickRepoCheckout(key).then(() => undefined))}
              >
                {folder ? "Change…" : "Choose folder…"}
              </Button>
              {folder && (
                <Button
                  variant="quiet"
                  aria-label={`Clear checkout for ${name}`}
                  onClick={() => shownError(optOut.clearRepoCheckout(key))}
                >
                  Clear
                </Button>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Settings › Accounts' "How it is sent": what Claude reads goes to the user's Claude account and nowhere else, and the
 * repositories Claude must never read.
 */
export function HowItIsSent({
  neverRead,
  optOut,
  shownError,
}: {
  neverRead: Record<string, string>;
  optOut: OptOut;
  shownError: (work: Promise<void>) => void;
}) {
  // null while the list of repositories to add from is closed.
  const [adding, setAdding] = useState<InboxRepo[] | null>(null);
  const add = () => shownError(optOut.repos().then((repos) => setAdding(repos.filter((r) => !(r.key in neverRead)))));
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">How it is sent</h2>
      <div className="kd-settings-rows">
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">Where it goes</span>
            <span className="kd-settings-note">
              Your Claude account, under its data terms. Nothing is stored by MoonVane beyond this computer.
            </span>
          </div>
          <a className="kd-button" data-variant="secondary" href={DATA_TERMS} target="_blank" rel="noreferrer">
            Read the terms ↗
          </a>
        </div>
        <div className="kd-settings-row">
          <div className="kd-settings-text">
            <span className="kd-settings-label">Per-repo opt out</span>
            <span className="kd-settings-note">Repos Claude must never read.</span>
          </div>
          <Button variant="secondary" aria-expanded={adding !== null} onClick={adding ? () => setAdding(null) : add}>
            {adding ? "Done" : "Add repo"}
          </Button>
        </div>
        {adding?.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">
              No other repo has an open pull request for you, or one on a work item you opened. Repos show here once
              MoonVane has read them.
            </span>
          </div>
        )}
        {adding?.map((r) => (
          <div key={r.key} className="kd-settings-row">
            <code className="kd-settings-rule">{r.name}</code>
            <Button
              variant="secondary"
              aria-label={`Never read ${r.name}`}
              onClick={() => {
                setAdding(adding.filter((a) => a !== r));
                shownError(optOut.neverRead(r.key));
              }}
            >
              Never read
            </Button>
          </div>
        ))}
        {Object.entries(neverRead).map(([key, name]) => (
          <div key={key} className="kd-settings-row">
            <code className="kd-settings-rule">{name}</code>
            <Button
              variant="secondary"
              aria-label={`Read ${name} again`}
              onClick={() => shownError(optOut.readAgain(key))}
            >
              Read again
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

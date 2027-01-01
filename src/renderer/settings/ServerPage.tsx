// How your server is, on its page in Settings (plan SV8, board SV-server). Each group also says it in Settings' list, by
// what its heading has in `data-says`.

import type { ServerAbout, SignIn } from "@moonvane/core/server-control";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { ServerState } from "../../main/server/server-sessions.js";
import type { OwnServerBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { counted } from "../window/sessions.js";

type Says = { says?: string | undefined; tone?: "waiting" | "error" | undefined };

export const Group = ({ title, says, tone, children }: { title: string; children: ReactNode } & Says) => (
  <div className="kd-settings-group">
    <h2 className="kd-settings-caps" data-says={says} data-tone={tone}>
      {title}
    </h2>
    <div className="kd-settings-rows">{children}</div>
  </div>
);

export const Row = (props: {
  ring?: RingState;
  label: string;
  note: ReactNode;
  failed?: ReactNode;
  children?: ReactNode;
}) => (
  <div className="kd-settings-row">
    {props.ring && <StatusRing state={props.ring} size={14} />}
    <div className="kd-settings-text">
      <span className="kd-settings-label">{props.label}</span>
      <span className="kd-settings-note">{props.note}</span>
      {props.failed}
    </div>
    {props.children}
  </div>
);

const Failed = ({ why }: { why: string | null }) =>
  why && (
    <span className="kd-settings-note kd-settings-error" role="alert">
      {why}
    </span>
  );

type Ask = OwnServerBridge["ask"];

/** Something asked of the server from a row: why it didn't do it, and whether it still does. */
function useAsking() {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const does = (work: () => Promise<void>) => {
    setAsking(true);
    setError(null);
    void work()
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setAsking(false));
  };
  return { asking, error, does };
}

/** How long it has run, in its largest unit. */
function lasted(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return counted(minutes, "minute");
  return minutes < 60 * 24
    ? counted(Math.floor(minutes / 60), "hour")
    : counted(Math.floor(minutes / (60 * 24)), "day");
}

/** `children`: what you can do about the connection itself. */
export function ServerPage(props: {
  state: ServerState;
  bridge: Pick<OwnServerBridge, "ask">;
  onShow: (id: string) => void;
  failed: ReactNode;
  children: ReactNode;
}) {
  const { state, bridge, onShow, failed, children } = props;
  const { name, lost, since } = state;
  return (
    <>
      <Connection state={state} ask={bridge.ask} failed={failed}>
        {children}
      </Connection>
      {!lost && <Sessions state={state} onShow={onShow} />}
      {!lost && since !== null && <About key={since} state={state} ask={bridge.ask} />}
      {!lost && since === null && (
        <Group title="Version" says="too old" tone="waiting">
          <Row
            ring="waiting"
            label={`The MoonVane on ${name} is older than this one`}
            note="On the server, in a terminal: moonvane --remote-control update. This page then shows its accounts and repositories."
          />
        </Group>
      )}
    </>
  );
}

function Connection(props: { state: ServerState; ask: Ask; failed: ReactNode; children: ReactNode }) {
  const { state, ask, failed, children } = props;
  const { name, address, paused, lost, since } = state;
  const { asking, error, does } = useAsking();
  const note = lost
    ? `${address} · not reached since ${clockTime(lost.since, Date.now())}. ${lost.why}`
    : [
        address,
        "reached now",
        ...(since === null ? [] : [`running for ${lasted(Date.now() - since)}`]),
        ...(paused ? ["paused"] : []),
      ].join(" · ");
  const says: Says = lost ? { says: "not reached", tone: "error" } : { says: paused ? "paused" : "reached" };
  return (
    <Group title="Connection" {...says}>
      <Row ring={lost ? "error" : "done"} label={name} note={note} failed={failed || <Failed why={error} />}>
        {!lost && since !== null && (
          <Button
            variant="secondary"
            disabled={asking}
            onClick={() => does(async () => void (await ask({ word: paused ? "resume" : "pause" })))}
          >
            {paused ? "Go on" : "Pause"}
          </Button>
        )}
        {children}
      </Row>
    </Group>
  );
}

function Sessions({ state, onShow }: { state: ServerState; onShow: (id: string) => void }) {
  const { sessions, name } = state;
  const waiting = sessions.filter((one) => one.state === "needs-you");
  const [first] = waiting;
  const needs = waiting.length === 1 ? "1 needs you" : `${waiting.length} need you`;
  if (sessions.length === 0)
    return (
      <Group title="Sessions" says="none">
        <Row ring="idle" label="No sessions there" note={`Pick Run on ${name} when you start one.`} />
      </Group>
    );
  const says: Says = first ? { says: needs, tone: "waiting" } : { says: `${sessions.length} there` };
  return (
    <Group title="Sessions" {...says}>
      <Row
        ring={first ? "waiting" : "done"}
        label={`${sessions.length} there${first ? `, ${needs}` : ""}`}
        note="They stand among yours in the list."
      >
        {first && (
          <Button variant="secondary" onClick={() => onShow(first.id)}>
            Show it
          </Button>
        )}
      </Row>
    </Group>
  );
}

/** What the server has to be asked for. Its accounts take it some seconds. By `since`, as it may have another version then. */
function About({ state, ask }: { state: ServerState; ask: Ask }) {
  const [about, setAbout] = useState<ServerAbout | { error: string } | null>(null);
  const look = useCallback(
    () =>
      ask({ word: "about" }).then(
        (said) => setAbout(said.about ?? { error: "It gave no answer." }),
        (err: unknown) => setAbout({ error: errorText(err) }),
      ),
    [ask],
  );
  useEffect(() => void look(), [look]);
  const repositories = <Repositories state={state} ask={ask} />;
  if (about === null || "error" in about) {
    const row = about ? (
      <Row ring="error" label={`${state.name} can't say who it is signed in as`} note={about.error}>
        <Button
          variant="secondary"
          onClick={() => {
            setAbout(null);
            void look();
          }}
        >
          Try again
        </Button>
      </Row>
    ) : (
      <Row ring="idle" label="Looking" note={`${state.name} asks Claude, GitHub and Azure DevOps.`} />
    );
    return (
      <>
        <Group title="Accounts" {...(about && { says: "can't tell" })}>
          {row}
        </Group>
        {repositories}
      </>
    );
  }
  const { restarts } = about;
  return (
    <>
      <Accounts state={state} about={about} ask={ask} onChanged={look} />
      {repositories}
      <Group title="Logs" says={restarts > 0 ? `restarted ${restarts}×` : "nothing wrong"}>
        {restarts > 0 ? (
          <Row
            ring="waiting"
            label={`The service started again ${counted(restarts, "time")}`}
            note="On the server, moonvane --remote-control logs says why."
          />
        ) : (
          <Row ring="done" label="Nothing wrong" note="The service hasn't started again by itself." />
        )}
      </Group>
      <Version {...about} />
    </>
  );
}

const ACCOUNTS: readonly [SignIn, string][] = [
  ["claude", "Claude"],
  ["github", "GitHub"],
  ["azure", "Azure DevOps"],
];

function Accounts(props: { state: ServerState; about: ServerAbout; ask: Ask; onChanged: () => Promise<void> }) {
  const { state, about, ask, onChanged } = props;
  const signedIn = ACCOUNTS.filter(([which]) => about.accounts[which].state === "in").length;
  // Without Claude no session there can work, and without the others some can.
  const tone = about.accounts.claude.state === "in" ? undefined : "waiting";
  return (
    <Group title="Accounts" says={`${signedIn} of ${ACCOUNTS.length}`} tone={tone}>
      {ACCOUNTS.map(([which, name]) => (
        <AccountRow
          key={which}
          name={name}
          account={about.accounts[which]}
          // They would all stop, so that is asked first.
          stops={which === "claude" ? state.sessions.length : 0}
          onSignOut={async () => {
            await ask({ word: "sign-out", account: which });
            await onChanged();
          }}
        />
      ))}
    </Group>
  );
}

function accountNote(name: string, account: ServerAbout["accounts"][SignIn]): string {
  // Claude's is known by its plan: "the max plan".
  const how = name === "Claude" ? "with" : "as";
  if (account.state === "in") return account.as ? `Signed in ${how} ${account.as}` : "Signed in";
  if (account.state === "failed") return `The server can't tell. ${account.why}`;
  return account.state === "out" ? "Not signed in" : `The server doesn't have the tool that signs in to ${name}.`;
}

function AccountRow(props: {
  name: string;
  account: ServerAbout["accounts"][SignIn];
  stops: number;
  onSignOut: () => Promise<void>;
}) {
  const { name, account, stops, onSignOut } = props;
  const [sure, setSure] = useState(false);
  const { asking, error, does } = useAsking();
  const isIn = account.state === "in";
  const signOut = () => {
    setSure(false);
    does(onSignOut);
  };
  const label = <span className="kd-sr-only">: {name}</span>;
  return (
    <Row
      ring={isIn ? "done" : account.state === "failed" ? "error" : "idle"}
      label={name}
      note={sure ? `${counted(stops, "session")} there can't go on without it.` : accountNote(name, account)}
      failed={<Failed why={error} />}
    >
      {sure && (
        <Button variant="secondary" onClick={() => setSure(false)}>
          Stay signed in
        </Button>
      )}
      {isIn && (
        <Button variant="secondary" disabled={asking} onClick={stops > 0 && !sure ? () => setSure(true) : signOut}>
          Sign out{label}
        </Button>
      )}
    </Row>
  );
}

function Repositories({ state, ask }: { state: ServerState; ask: Ask }) {
  const { repositories, sessions, name } = state;
  const all = repositories ?? [];
  return (
    <Group title="Repositories" says={`${all.length}`}>
      {all.length === 0 && (
        <Row
          label="No repositories there yet"
          note={`On ${name}, in a terminal: moonvane --remote-control clone <address>.`}
        />
      )}
      {all.map((one) => (
        <RepositoryRow
          key={one.name}
          name={one.name}
          server={name}
          sessions={sessions.filter(({ repository }) => repository === one.name)}
          ask={ask}
        />
      ))}
    </Group>
  );
}

function RepositoryRow(props: { name: string; server: string; sessions: ServerState["sessions"]; ask: Ask }) {
  const { name, server, sessions, ask } = props;
  /** What would be lost with it, once you asked to delete it. */
  const [loses, setLoses] = useState<string[] | null>(null);
  const { asking, error, does } = useAsking();
  const commits = sessions.reduce((sum, { onlyHere }) => sum + (onlyHere?.commits ?? 0), 0);
  const counts = [
    sessions.length > 0 ? counted(sessions.length, "session") : "No sessions",
    ...(commits > 0 ? [`${counted(commits, "commit")} ${commits === 1 ? "isn't" : "aren't"} pushed`] : []),
  ].join(" · ");
  const askTo = (sure: boolean) =>
    does(async () => {
      const { deletes } = await ask({ word: "delete", repository: name, sure });
      setLoses(deletes && !deletes.done ? deletes.left : null);
    });
  return (
    <Row label={name} note={loses ? <Loses lines={loses} server={server} /> : counts} failed={<Failed why={error} />}>
      {loses && (
        <Button variant="secondary" onClick={() => setLoses(null)}>
          Keep it
        </Button>
      )}
      <Button variant="secondary" disabled={asking} onClick={() => askTo(loses !== null)}>
        {loses ? "Delete it for good" : "Delete"}
        <span className="kd-sr-only">: {name}</span>
      </Button>
    </Row>
  );
}

function Loses({ lines, server }: { lines: readonly string[]; server: string }) {
  if (lines.length === 0) return `All its work is pushed. Its clone and worktrees on ${server} go.`;
  return (
    <>
      Only on {server}, and gone with it:
      {lines.map((line) => (
        <span key={line} className="kd-settings-file kd-settings-loses">
          {line}
        </span>
      ))}
    </>
  );
}

function Version({ version }: Pick<ServerAbout, "version">) {
  const isNewest = "newest" in version && version.newest === version.mine;
  const note =
    "why" in version
      ? `Can't tell whether there is a newer one. ${version.why}`
      : isNewest
        ? "The newest there is."
        : `${version.newest} is ready. On the server, in a terminal: moonvane --remote-control update.`;
  const says = "why" in version ? "can't tell" : isNewest ? "the newest" : `${version.newest} ready`;
  return (
    <Group title="Version" says={says}>
      <Row ring={isNewest ? "done" : "idle"} label={`MoonVane ${version.mine}`} note={note} />
    </Group>
  );
}

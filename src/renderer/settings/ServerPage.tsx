// How your server is, on its page in Settings (plan SV8, board SV-server). Each group also says it in Settings' list, by
// what its heading has in `data-says`.

import type { ProviderId } from "@moonvane/core/protocol";
import type { ServerAbout, ServerLimits, SignIn } from "@moonvane/core/server-control";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ServerState } from "../../main/server/server-sessions.js";
import type { OwnServerBridge } from "../../shared/ipc.js";
import { LIMIT_CHOICES } from "../../shared/server-limits.js";
import type { ViewWord } from "../../shared/terminal.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { layerOpen } from "../../ui/sheet-open.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { TERMINAL } from "../keys.js";
import { lazyView } from "../lazy-view.js";
import { stepTabs } from "../tabs.js";
import { counted } from "../window/sessions.js";
import { COMES_BACK } from "./SectionGroups.js";

const ServerView = lazyView(async () => (await import("./ServerView.js")).ServerView);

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

const HALVES = ["Settings", "Its view"] as const;
type Half = (typeof HALVES)[number];

/** The section's button in Settings' list, from where ⇥ steps through the halves and not through the list. */
const LISTED = '.kd-settings-section[aria-current="page"]';

/** Whether ⇥ there is for the halves. In the page it goes from button to button, and in the view to the program. */
function isForHalves(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || layerOpen() || !(e.target instanceof Element)) return false;
  if (e.target.closest(TERMINAL)) return e.shiftKey;
  return (
    e.target.closest(`${LISTED}, .kd-settings-in`) !== null || e.target.querySelector(".kd-settings-rest") !== null
  );
}

/** Which half of the page shows, and what the server's view opens on. */
function useHalves({ isAt, onTop }: { isAt: boolean; onTop: () => void }) {
  const [half, setHalf] = useState<Half>("Settings");
  const [word, setWord] = useState<ViewWord | null>(null);
  /** The times the settings came back: what they say may have changed meanwhile. */
  const [backs, setBacks] = useState(0);
  const shows = useCallback((to: Half, on: ViewWord | null = null) => {
    setHalf(to);
    setWord(on);
    if (to === "Settings") setBacks((n) => n + 1);
  }, []);
  const turn = useCallback(
    (to: Half, on?: ViewWord | null) => {
      shows(to, on);
      onTop();
    },
    [shows, onTop],
  );
  /** To the settings, with the keyboard where ⇥ goes to the view again. The view can end while you are elsewhere. */
  const back = useCallback(() => {
    if (!isAt) return shows("Settings");
    turn("Settings");
    document.querySelector<HTMLElement>(LISTED)?.focus();
  }, [isAt, shows, turn]);
  useEffect(() => {
    if (!isAt) return;
    const onKey = (e: KeyboardEvent) => {
      if (isForHalves(e)) stepTabs(e, HALVES, half, (to) => (to === "Settings" ? back() : turn(to)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAt, half, turn, back]);
  return { half, word, backs, shows, turn, back };
}

/** `children`: what you can do about the connection itself. */
export function ServerPage(props: {
  state: ServerState;
  bridge: Pick<OwnServerBridge, "ask" | "view">;
  onShow: (id: string) => void;
  isAt: boolean;
  isSearched: boolean;
  onTop: () => void;
  failed: ReactNode;
  children: ReactNode;
}) {
  const { state, bridge, isSearched } = props;
  const { half, word, backs, shows, turn, back } = useHalves(props);
  // A search finds the settings.
  const isBehind = half === "Its view" && !isSearched;
  const settings = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = settings.current;
    // At once, as whoever asked goes to one of them next.
    const comes = () => flushSync(() => shows("Settings"));
    el?.addEventListener(COMES_BACK, comes);
    return () => el?.removeEventListener(COMES_BACK, comes);
  }, [shows]);
  return (
    <>
      <div className="kd-server-halves">
        <RadioGroup
          className="kd-segmented"
          aria-label="Your server"
          value={half}
          onValueChange={(v) => turn(HALVES.find((one) => one === v) ?? half)}
        >
          {HALVES.map((one) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={one} className="kd-segment">
              <Radio value={one} className="kd-sr-only" />
              {one}
            </label>
          ))}
        </RadioGroup>
        <Kbd keys={isBehind ? "⇧⇥" : "⇥"} />
      </div>
      {half === "Its view" && (
        // Kept during a search: opened again, it would take the keyboard, and begin once more with what you asked for.
        <div className="kd-server-its" hidden={isSearched}>
          <Suspense>
            <ServerView name={state.name} open={bridge.view} word={word} onBack={back} />
          </Suspense>
        </div>
      )}
      <div ref={settings} className="kd-server-settings" data-behind={isBehind || undefined}>
        <ServerSettings {...props} backs={backs} onView={(on) => turn("Its view", on)} />
      </div>
    </>
  );
}

/** Opens the server's view, on a word when there is a button for it here. */
type OnView = (word: ViewWord | null) => void;

function ServerSettings(props: {
  state: ServerState;
  bridge: Pick<OwnServerBridge, "ask">;
  onShow: (id: string) => void;
  backs: number;
  onView: OnView;
  failed: ReactNode;
  children: ReactNode;
}) {
  const { state, bridge, onShow, backs, onView, failed, children } = props;
  const { name, lost, since } = state;
  return (
    <>
      <Connection state={state} ask={bridge.ask} failed={failed}>
        {children}
      </Connection>
      {!lost && <Sessions state={state} onShow={onShow} />}
      {!lost && since !== null && <About key={since} state={state} ask={bridge.ask} backs={backs} onView={onView} />}
      {!lost && since === null && state.limits && <Limits limits={state.limits} ask={bridge.ask} />}
      {!lost && since === null && (
        <Group title="Version" says="too old" tone="waiting">
          <Row
            ring="waiting"
            label={`The MoonVane on ${name} is older than this one`}
            note="Update it in its view. This page then shows its accounts and repositories."
          >
            <Button variant="secondary" onClick={() => onView(null)}>
              Open its view
            </Button>
          </Row>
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

type Limit = keyof ServerLimits;

const LIMITS: readonly [Limit, label: string, note: string, says: (to: number | null) => string][] = [
  ["atOnce", "Sessions at the same time", "One more waits until another is idle.", (to) => `${to ?? "no limit"}`],
  ["hours", "Go on without you for", "Then it pauses, until you look at it.", (to) => (to ? `${to} h` : "always")],
  ["plan", "Start nothing new at", "Of Claude's 5-hour plan limit.", (to) => `${to}%`],
];

/** What to pick from, with what holds now where that was typed on the server. */
function choicesWith(limit: Limit, now: number | null): (number | null)[] {
  const choices: (number | null)[] = LIMIT_CHOICES[limit].filter((one) => one !== null || limit === "hours");
  const size = (one: number | null) => one ?? Number.POSITIVE_INFINITY;
  return choices.includes(now) ? choices : [...choices, now].sort((a, b) => size(a) - size(b));
}

function Limits({ limits, ask }: { limits: ServerLimits; ask: Ask }) {
  const { atOnce } = limits;
  return (
    <Group title="Limits" says={atOnce === null ? "no limit" : `${atOnce} at a time`}>
      {LIMITS.map(([limit, label, note, says]) => (
        <LimitRow
          key={limit}
          {...{ label, note, says }}
          now={limits[limit]}
          choices={choicesWith(limit, limits[limit])}
          onPick={async (to) => void (await ask({ word: "limits", limits: { [limit]: to } }))}
        />
      ))}
    </Group>
  );
}

function LimitRow(props: {
  label: string;
  note: string;
  says: (to: number | null) => string;
  now: number | null;
  choices: readonly (number | null)[];
  onPick: (to: number | null) => Promise<void>;
}) {
  const { label, note, says, now, choices, onPick } = props;
  const { error, does } = useAsking();
  return (
    <Row label={label} note={note} failed={<Failed why={error} />}>
      <RadioGroup
        className="kd-segmented"
        aria-label={label}
        value={says(now)}
        onValueChange={(v) => {
          const to = choices.find((one) => says(one) === v);
          if (to !== undefined) does(() => onPick(to));
        }}
      >
        {choices.map((one) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={says(one)} className="kd-segment">
            <Radio value={says(one)} className="kd-sr-only" />
            {says(one)}
          </label>
        ))}
      </RadioGroup>
    </Row>
  );
}

/** What the server has to be asked for. Its accounts take it some seconds. By `since`, as it may have another version then. */
function About(props: { state: ServerState; ask: Ask; backs: number; onView: OnView }) {
  const { state, ask, backs, onView } = props;
  const [about, setAbout] = useState<ServerAbout | { error: string } | null>(null);
  const look = useCallback(
    () =>
      ask({ word: "about" }).then(
        (said) => setAbout(said.about ?? { error: "It gave no answer." }),
        (err: unknown) => setAbout({ error: errorText(err) }),
      ),
    [ask],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `backs` is a trigger: you may have signed in meanwhile.
  useEffect(() => void look(), [look, backs]);
  const limits = state.limits ? <Limits limits={state.limits} ask={ask} /> : null;
  const repositories = <Repositories state={state} ask={ask} onClone={() => onView("clone")} />;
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
      <Row ring="idle" label="Looking" note={`${state.name} asks Claude, Antigravity, GitHub and Azure DevOps.`} />
    );
    return (
      <>
        {limits}
        <Group title="Accounts" {...(about && { says: "can't tell" })}>
          {row}
        </Group>
        {repositories}
      </>
    );
  }
  const { restarts } = about;
  const reads = (
    <Button variant="secondary" onClick={() => onView("logs")}>
      Read them
    </Button>
  );
  return (
    <>
      <Providers state={state} about={about} ask={ask} onChanged={look} onView={onView} />
      {limits}
      <Accounts about={about} ask={ask} onChanged={look} onView={onView} />
      {repositories}
      <Group title="Logs" says={restarts > 0 ? `restarted ${restarts}×` : "nothing wrong"}>
        {restarts > 0 ? (
          <Row
            ring="waiting"
            label={`The service started again ${counted(restarts, "time")}`}
            note="What it logged says why."
          >
            {reads}
          </Row>
        ) : (
          <Row ring="done" label="Nothing wrong" note="The service hasn't started again by itself.">
            {reads}
          </Row>
        )}
      </Group>
      <Version {...about} onUpdate={() => onView("update")} />
    </>
  );
}

const PROVIDERS: readonly [ProviderId, string][] = [
  ["claude", "Claude"],
  ["antigravity", "Antigravity"],
];

const PROVIDER_NAME: Record<ProviderId, string> = { claude: "Claude", antigravity: "Antigravity" };

const ACCOUNTS: readonly [Extract<SignIn, "github" | "azure">, string][] = [
  ["github", "GitHub"],
  ["azure", "Azure DevOps"],
];

function Providers(props: {
  state: ServerState;
  about: ServerAbout;
  ask: Ask;
  onChanged: () => Promise<void>;
  onView: OnView;
}) {
  const { state, about, ask, onChanged, onView } = props;
  const { error, does } = useAsking();
  const defaultProvider = state.defaultProvider ?? "claude";
  const defaultIn = about.accounts[defaultProvider].state === "in";
  return (
    <Group title="Providers" says={PROVIDER_NAME[defaultProvider]} tone={defaultIn ? undefined : "waiting"}>
      <Row
        label="Default provider"
        note={`Used when starting sessions on ${state.name} from SSH or without a pick.`}
        failed={<Failed why={error} />}
      >
        <RadioGroup
          className="kd-segmented"
          aria-label="Default provider"
          value={defaultProvider}
          onValueChange={(v) => {
            const next = PROVIDERS.find(([id]) => id === v)?.[0];
            if (next) does(async () => void (await ask({ word: "provider", provider: next })));
          }}
        >
          {PROVIDERS.map(([id, name]) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={id} className="kd-segment">
              <Radio value={id} className="kd-sr-only" />
              {name}
            </label>
          ))}
        </RadioGroup>
      </Row>
      {PROVIDERS.map(([which, name]) => {
        const count = state.sessions.filter((s) => (s.provider ?? "claude") === which).length;
        return (
          <AccountRow
            key={which}
            which={which}
            name={name}
            serverName={state.name}
            account={about.accounts[which]}
            stops={count}
            onSignIn={() => onView(`sign-in ${which}`)}
            onSignOut={async () => {
              await ask({ word: "sign-out", account: which });
              await onChanged();
            }}
          />
        );
      })}
    </Group>
  );
}

function Accounts(props: { about: ServerAbout; ask: Ask; onChanged: () => Promise<void>; onView: OnView }) {
  const { about, ask, onChanged, onView } = props;
  const signedIn = ACCOUNTS.filter(([which]) => about.accounts[which].state === "in").length;
  return (
    <Group title="Accounts" says={`${signedIn} of ${ACCOUNTS.length}`}>
      {ACCOUNTS.map(([which, name]) => (
        <AccountRow
          key={which}
          which={which}
          name={name}
          account={about.accounts[which]}
          stops={0}
          onSignIn={() => onView(`sign-in ${which}`)}
          onSignOut={async () => {
            await ask({ word: "sign-out", account: which });
            await onChanged();
          }}
        />
      ))}
    </Group>
  );
}

function signedInNote(which: SignIn, as: string | null): string {
  if (which === "claude") {
    return as ? `Signed in with ${as} · bundled with MoonVane` : "Signed in · bundled with MoonVane";
  }
  if (which === "antigravity") return as ? `Signed in via ${as}` : "Signed in via agy";
  return as ? `Signed in as ${as}` : "Signed in";
}

function accountNote(
  which: SignIn,
  name: string,
  account: ServerAbout["accounts"][SignIn],
  serverName?: string,
): string {
  if (account.state === "in") return signedInNote(which, account.as);
  if (account.state === "failed") return `The server can't tell. ${account.why}`;
  if (account.state === "out") return "Not signed in";
  if (which === "antigravity") {
    return `agy isn't installed on ${serverName ?? "this server"}. Install agy, then Sign in.`;
  }
  return `The server doesn't have the tool that signs in to ${name}.`;
}

function AccountRow(props: {
  which: SignIn;
  name: string;
  serverName?: string;
  account: ServerAbout["accounts"][SignIn];
  stops: number;
  onSignIn: () => void;
  onSignOut: () => Promise<void>;
}) {
  const { which, name, serverName, account, stops, onSignIn, onSignOut } = props;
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
      note={
        sure
          ? `${counted(stops, "session")} there can't go on without it.`
          : accountNote(which, name, account, serverName)
      }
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
      {account.state === "out" && (
        <Button variant="secondary" onClick={onSignIn}>
          Sign in{label}
        </Button>
      )}
    </Row>
  );
}

function Repositories({ state, ask, onClone }: { state: ServerState; ask: Ask; onClone: () => void }) {
  const { repositories, sessions, trusted, name } = state;
  const all = repositories ?? [];
  return (
    <Group title="Repositories" says={`${all.length}`}>
      {all.map((one) => (
        <RepositoryRow
          key={one.name}
          name={one.name}
          server={name}
          sessions={sessions.filter(({ repository }) => repository === one.name)}
          trusted={trusted.includes(one.name)}
          ask={ask}
        />
      ))}
      <Row
        label={all.length === 0 ? "No repositories there yet" : "Another repository"}
        note="From GitHub, Azure DevOps or elsewhere, with the server's own sign-in."
      >
        <Button variant="secondary" onClick={onClone}>
          Clone
        </Button>
      </Row>
    </Group>
  );
}

function RepositoryRow(props: {
  name: string;
  server: string;
  sessions: ServerState["sessions"];
  trusted: boolean;
  ask: Ask;
}) {
  const { name, server, sessions, trusted, ask } = props;
  /** What would be lost with it, once you asked to delete it. */
  const [loses, setLoses] = useState<string[] | null>(null);
  const { asking, error, does } = useAsking();
  const commits = sessions.reduce((sum, { onlyHere }) => sum + (onlyHere?.commits ?? 0), 0);
  const counts = [
    sessions.length > 0 ? counted(sessions.length, "session") : "No sessions",
    ...(commits > 0 ? [`${counted(commits, "commit")} ${commits === 1 ? "isn't" : "aren't"} pushed`] : []),
    ...(trusted ? ["its settings load without asking"] : []),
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
      {trusted && !loses && (
        <Button
          variant="secondary"
          disabled={asking}
          onClick={() => does(async () => void (await ask({ word: "forget", repository: name })))}
        >
          Forget trust
          <span className="kd-sr-only">: {name}</span>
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

function Version({ version, onUpdate }: Pick<ServerAbout, "version"> & { onUpdate: () => void }) {
  const isNewest = "newest" in version && version.newest === version.mine;
  const note =
    "why" in version
      ? `Can't tell whether there is a newer one. ${version.why}`
      : isNewest
        ? "The newest there is."
        : `${version.newest} is ready. Sessions that work finish first.`;
  const says = "why" in version ? "can't tell" : isNewest ? "the newest" : `${version.newest} ready`;
  return (
    <Group title="Version" says={says}>
      <Row ring={isNewest ? "done" : "idle"} label={`MoonVane ${version.mine}`} note={note}>
        {!("why" in version) && !isNewest && (
          <Button variant="secondary" onClick={onUpdate}>
            Update
          </Button>
        )}
      </Row>
    </Group>
  );
}

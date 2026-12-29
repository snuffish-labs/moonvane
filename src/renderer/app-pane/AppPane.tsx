// The running app beside a session (plan LD3, docs/design/README.md "Running app"): the servers its folder names, and
// the page of one of them. Main runs the servers and owns the page (src/main/app-pane); this says where it goes.

import type { AppSize } from "@moonvane/core/protocol";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { ChevronLeft, MonitorSmartphone, RotateCw, Square } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { APP_SCREENS, type AppPage, type AppScreen, type AppServer, type AppServers } from "../../shared/app-pane.js";
import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { usePlace } from "./use-place.js";
import "./app-pane.css";

/** What Claude is asked when the folder names no server. */
export const SET_UP = `Set up this project's app for the App tab beside our chat. Find out how its web app is started, then write .claude/launch.json: {"version": "0.0.1", "configurations": [{"name", "runtimeExecutable", "runtimeArgs", "port"}]}, with one entry for each server and the port it listens on. Don't start anything; I start it from the tab.`;

const SCREENS: readonly { name: string; size: AppSize }[] = [
  { name: "Fit", size: "fit" },
  { name: "Phone", size: "phone" },
  { name: "Tablet", size: "tablet" },
  { name: "Desktop", size: "desktop" },
];
const sizeOf = (screen: AppScreen) => SCREENS.find((s) => APP_SCREENS[s.size]?.width === screen?.width);
const screenName = (screen: AppScreen) => sizeOf(screen)?.name ?? "Fit";
/** The same object each time: main sends a new one with every change, and the page would lose its place for it. */
const sameScreen = (screen: AppScreen): AppScreen => APP_SCREENS[sizeOf(screen)?.size ?? "fit"];

const RINGS: Record<AppServer["state"], RingState> = {
  off: "idle",
  starting: "working",
  running: "done",
  ended: "error",
};

const sizeWords = (screen: AppScreen) => (screen ? `${screen.width} × ${screen.height}` : "the pane's own");

/** How often the output of a server that starts is read again. */
const OUTPUT_MS = 1_000;

/** An address as its line shows it. */
const shortened = (url: string) => url.replace(/^http:\/\//, "").replace(/\/$/, "");
const isUp = (s: AppServer) => s.state === "starting" || s.state === "running";
/** Whether `url` is a page of the server at `address`. */
const isAt = (address: string, url: string) => URL.parse(url)?.origin === URL.parse(address)?.origin;

/** What a server says of itself, after its name. */
function stateWords(s: AppServer): string {
  if (s.state === "ended") return s.why ?? "It ended.";
  if (s.state === "starting") return `Starting. Nothing answers at ${shortened(s.address)} yet.`;
  if (s.state === "running") return `Runs on ${shortened(s.address)}`;
  return s.command === null ? "You start this one yourself" : "Off";
}

/** What a server wrote last, read again while `live`. */
function Output({ session, name, live, onError }: { session: string; name: string; live: boolean; onError: Fail }) {
  const [text, setText] = useState("");
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    let gone = false;
    const read = () =>
      void bridge()
        .app.output(session, name)
        .then((now) => !gone && setText(now.trimEnd()), onError);
    read();
    const again = live ? setInterval(read, OUTPUT_MS) : undefined;
    return () => {
      gone = true;
      clearInterval(again);
    };
  }, [session, name, live, onError]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the newest line is the one to see, after each read
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);
  if (text === "") return null;
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard has to reach it
    <section ref={box} className="kd-app-output" tabIndex={0} aria-label={`What ${name} wrote`}>
      {text}
    </section>
  );
}

type Fail = (err: unknown) => void;

function ServerRow(props: {
  session: string;
  server: AppServer;
  onStart: () => void;
  onStop: () => void;
  onOpen: () => void;
  onError: Fail;
}) {
  const { session, server, onError } = props;
  const [asked, setAsked] = useState(false);
  const { name, command, state } = server;
  const tells = state === "starting" || state === "ended" || (asked && state === "running");
  return (
    <li className="kd-app-server">
      <StatusRing state={RINGS[state]} size={14} />
      <div className="kd-app-server-text">
        <span className="kd-app-server-name">{name}</span>
        <span className="kd-app-note" role="status" data-tone={state === "ended" ? "error" : undefined}>
          {stateWords(server)}
        </span>
        {command !== null && <code className="kd-app-command">{command}</code>}
      </div>
      <span className="kd-app-acts">
        {state === "running" && command !== null && (
          <Button variant="quiet" aria-expanded={asked} onClick={() => setAsked(!asked)}>
            Output
            <span className="kd-sr-only">: {name}</span>
          </Button>
        )}
        {isUp(server) && command !== null && (
          <Button variant="secondary" onClick={props.onStop}>
            Stop
            <span className="kd-sr-only">: {name}</span>
          </Button>
        )}
        {state === "running" && (
          <Button variant="secondary" onClick={props.onOpen}>
            Open
            <span className="kd-sr-only">: {name}</span>
          </Button>
        )}
        {!isUp(server) && command !== null && (
          <Button variant="secondary" onClick={props.onStart}>
            {state === "ended" ? "Start again" : "Start"}
            <span className="kd-sr-only">: {name}</span>
          </Button>
        )}
      </span>
      {tells && <Output session={session} name={name} live={isUp(server)} onError={onError} />}
    </li>
  );
}

/** The size the page is laid out in, as a phone's or a wider screen's. */
function ScreenMenu({ screen, onScreen }: { screen: AppScreen; onScreen: (size: AppSize) => void }) {
  const now = screenName(screen);
  return (
    <Menu>
      <MenuTrigger className="kd-button" data-variant="secondary" aria-label={`Screen size: ${now}`}>
        <MonitorSmartphone className="kd-surf-icon" aria-hidden="true" />
        <span>{now}</span>
      </MenuTrigger>
      <MenuContent
        className="kd-ctx"
        aria-label="Screen size"
        align="end"
        sideOffset={4}
        onKeyDown={(e) => {
          if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        }}
      >
        <MenuRadioGroup<string>
          value={now}
          onValueChange={(name) => onScreen(SCREENS.find((s) => s.name === name)?.size ?? "fit")}
        >
          {SCREENS.map(({ name, size }) => (
            <MenuRadioItem key={name} className="kd-ctx-item" value={name} label={name} closeOnSelect>
              <span className="kd-ctx-label">{name}</span>
              <span className="kd-ctx-keys">{sizeWords(APP_SCREENS[size])}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** Back, reload and where the page is. */
function Bar(props: { page: AppPage; runs: Runs }) {
  const { page, runs } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const go = (e: FormEvent) => {
    e.preventDefault();
    if (typed === null) runs.step("reload");
    else runs.go(typed, () => setTyped(null));
  };
  return (
    <form className="kd-app-bar" onSubmit={go}>
      <Button
        variant="secondary"
        aria-label="Back"
        title="Back"
        disabled={!page.back}
        onClick={() => runs.step("back")}
      >
        <ChevronLeft className="kd-surf-icon" aria-hidden="true" />
      </Button>
      <Button variant="secondary" aria-label="Reload" title="Reload" onClick={() => runs.step("reload")}>
        <RotateCw className="kd-surf-icon" aria-hidden="true" />
      </Button>
      <input
        type="text"
        className="kd-app-address"
        aria-label="Address"
        spellCheck={false}
        value={typed ?? shortened(page.url)}
        onChange={(e) => setTyped(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => {
          if (e.key !== "Escape" || typed === null) return;
          e.preventDefault();
          setTyped(null);
        }}
      />
      <ScreenMenu screen={page.screen} onScreen={runs.setScreen} />
    </form>
  );
}

/** Where main puts the page, and the picture that stands in for it. */
function Page({ session, screen, onError }: { session: string; screen: AppScreen; onError: Fail }) {
  const place = useRef<HTMLDivElement>(null);
  const picture = usePlace(place, session, screen, onError);
  return (
    // biome-ignore lint/a11y/useSemanticElements: no element is a page of its own that takes the keyboard when asked
    <div
      ref={place}
      role="group"
      className="kd-app-page"
      aria-label="The app's page. Press Enter to use it."
      // biome-ignore lint/a11y/noNoninteractiveTabindex: Enter gives the page the keyboard
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        bridge().app.focus(session).catch(onError);
      }}
    >
      {picture && <img src={picture} alt="" />}
    </div>
  );
}

/** The session's servers and its page, as main last said; undefined until it has. `turns` changes as a turn starts or ends. */
function useApp(session: string, turns: boolean, onError: Fail) {
  const [servers, setServers] = useState<AppServers>();
  const [page, setPage] = useState<AppPage | null>();
  useEffect(() => bridge().app.page(session, setPage), [session]);
  const read = useCallback(() => bridge().app.servers(session).then(setServers, onError), [session, onError]);
  useEffect(() => {
    const again = () => void read();
    const off = bridge().app.onServers((changed) => changed === session && again());
    // The file is yours to change too, in another window.
    window.addEventListener("focus", again);
    return () => {
      off();
      window.removeEventListener("focus", again);
    };
  }, [session, read]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Claude may have written the file in a turn
  useEffect(() => void read(), [read, turns]);
  return { servers, page };
}

/** What your presses do. `fail` is told of what went wrong, null as another starts. */
function useRuns(session: string, servers: readonly AppServer[], page: AppPage | null | undefined, fail: Fail) {
  const { app } = bridge();
  /** The servers stand where the page was. */
  const [listing, setListing] = useState(false);
  const go = (address: string, then?: () => void) => {
    fail(null);
    app.go(session, address).then(() => {
      setListing(false);
      then?.();
    }, fail);
  };
  const step = (how: "back" | "reload") => {
    fail(null);
    setListing(false);
    app.step(session, how).catch(fail);
  };
  const setScreen = (size: AppSize) => void app.screen(session, size).catch(fail);
  const start = (s: AppServer) => {
    fail(null);
    app.start(session, s.name).catch(fail);
  };
  const stop = (s: AppServer) => void app.stop(session, s.name).catch(fail);
  const running = servers.filter((s) => s.command !== null && isUp(s));
  const stopAll = () => {
    fail(null);
    setListing(false);
    for (const s of running) stop(s);
    app.close(session).catch(fail);
  };

  // A page that nothing answered for comes by itself once its server does.
  const up = page ? serverOf(servers, page)?.state === "running" : false;
  const onUp = useEffectEvent(() => {
    if (page?.failed != null) app.step(session, "reload").catch(fail);
  });
  useEffect(() => {
    if (up) onUp();
  }, [up]);
  return { ...{ listing, setListing, running }, ...{ go, step, setScreen, start, stop, stopAll } };
}

type Runs = ReturnType<typeof useRuns>;
type Ask = ((text: string) => void) | undefined;

const serverOf = (servers: readonly AppServer[], page: AppPage) => servers.find((s) => isAt(s.address, page.url));

/** The servers to start, or what to do when the folder names none. */
function ServerList(props: { session: string; servers: AppServers; runs: Runs; onAsk: Ask; onError: Fail }) {
  const { session, runs, onAsk } = props;
  const { list, wrong } = props.servers;
  const askTo = (label: string, text: string) =>
    onAsk && (
      <Button variant="secondary" onClick={() => onAsk(text)}>
        {label}
      </Button>
    );
  const rows = list.length > 0 && (
    <ul className="kd-app-servers" aria-label="Servers">
      {list.map((s) => (
        <ServerRow
          key={s.name}
          session={session}
          server={s}
          onStart={() => runs.start(s)}
          onStop={() => runs.stop(s)}
          onOpen={() => runs.go(s.address)}
          onError={props.onError}
        />
      ))}
    </ul>
  );
  if (wrong !== null) {
    return (
      <>
        {rows}
        <EmptyState scene="failed" line={wrong}>
          {askTo("Ask Claude to fix it", `Fix .claude/launch.json. MoonVane says: ${wrong}`)}
        </EmptyState>
      </>
    );
  }
  if (rows) return rows;
  return (
    <EmptyState scene="same" line="This project hasn't said how its app starts. Claude can find out and write it down.">
      {askTo("Ask Claude to set it up", SET_UP)}
    </EmptyState>
  );
}

/** How the page's server does, or what Claude does with the page, and the way to the servers. */
function Foot({ page, servers, runs }: { page: AppPage; servers: readonly AppServer[]; runs: Runs }) {
  const its = serverOf(servers, page);
  const loading = page.loading && its?.state !== "ended";
  return (
    <div className="kd-app-foot">
      {page.act !== null ? (
        <>
          <StatusRing state="working" size={14} />
          <span className="kd-app-note">
            <b>Claude </b>
            {page.act}
          </span>
        </>
      ) : (
        <>
          {its && <StatusRing state={RINGS[its.state]} size={14} />}
          <span className="kd-app-note" role="status">
            {its && <b>{its.name} </b>}
            {loading ? "Loading" : its ? stateWords(its) : "None of this project's servers"}
          </span>
        </>
      )}
      {page.errors > 0 && (
        <span className="kd-app-errors">
          <span aria-hidden="true">✗</span> {page.errors === 1 ? "1 error" : `${page.errors} errors`} in the console
        </span>
      )}
      {servers.length > 0 && (
        <Button variant="quiet" aria-pressed={runs.listing} onClick={() => runs.setListing(!runs.listing)}>
          Servers
        </Button>
      )}
    </div>
  );
}

/** A page that went for an address outside this computer. */
function Refused({ address }: { address: string }) {
  return (
    <p className="kd-app-note kd-app-refused" role="status">
      <span>The page wanted to go to {shortened(address)}, which isn't on this computer.</span>
      <a className="kd-button" data-variant="quiet" href={address} target="_blank" rel="noreferrer noopener">
        Open in the browser
      </a>
    </p>
  );
}

/** A page that isn't there: start the server it waits for, or load it again. */
function Failed(props: { page: AppPage; line: string; servers: readonly AppServer[]; runs: Runs }) {
  const { runs } = props;
  const its = serverOf(props.servers, props.page);
  const down = its && its.command !== null && !isUp(its) ? its : undefined;
  return (
    <div className="kd-app-page">
      <EmptyState scene="failed" line={props.line}>
        <Button variant="secondary" onClick={() => (down ? runs.start(down) : runs.step("reload"))}>
          {down ? `Start ${down.name}` : "Try again"}
        </Button>
      </EmptyState>
    </div>
  );
}

export function AppPane(props: {
  session: string;
  /** Claude works in the session. */
  busy: boolean;
  /** Where the stage's head has room for Stop. */
  head: HTMLElement | null;
  /** Sends Claude a message; undefined when the session takes none. */
  onAsk: Ask;
}) {
  const { session, head } = props;
  const [error, setError] = useState<string | null>(null);
  const fail = useCallback((err: unknown) => setError(err === null ? null : errorText(err)), []);
  const { servers, page } = useApp(session, props.busy, fail);
  const list = servers?.list ?? [];
  const runs = useRuns(session, list, page, fail);
  const shown = page && !runs.listing ? page : null;
  const stops = runs.running.length > 0;
  return (
    <section className="kd-app" aria-label="App">
      {head &&
        (page || stops) &&
        createPortal(
          <Button variant="secondary" onClick={runs.stopAll}>
            <Square className="kd-surf-icon" aria-hidden="true" />
            {stops ? "Stop" : "Close"}
          </Button>,
          head,
        )}
      {page && <Bar page={page} runs={runs} />}
      {error && (
        <p className="kd-stage-alert" role="alert">
          {error}
        </p>
      )}
      {page?.refused && <Refused address={page.refused} />}
      {shown?.failed && <Failed page={shown} line={shown.failed} servers={list} runs={runs} />}
      {shown && !shown.failed && <Page session={session} screen={sameScreen(shown.screen)} onError={fail} />}
      {page !== undefined && !shown && servers && (
        <ServerList session={session} servers={servers} runs={runs} onAsk={props.onAsk} onError={fail} />
      )}
      {page && <Foot page={page} servers={list} runs={runs} />}
    </section>
  );
}

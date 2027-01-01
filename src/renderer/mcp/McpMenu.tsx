// The MCP servers of the shown session (MC3, docs/design/README.md "MCP servers"): an item in the status bar that says
// how they do, and a menu over it with each server, what it needs of you and its tools.

import type { McpServerInfo } from "@moonvane/core/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { type KeyboardEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ServersBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { isKey, useKeys } from "../bound-keys.js";
import { typing } from "../keys.js";
import type { SessionSnapshot } from "../session/session-views.js";
import type { McpAsk, McpState } from "../session/types.js";
import { meaning, useAddServer, Where } from "./add-server.js";
import "./mcp-menu.css";

const needsYou = (s: McpServerInfo) => s.status === "failed" || s.status === "needs-auth";

const RINGS: Record<McpServerInfo["status"], RingState> = {
  connected: "done",
  failed: "error",
  "needs-auth": "waiting",
  pending: "working",
  disabled: "idle",
};

/** The item's words after `MCP`. */
export function barWords(servers: readonly McpServerInfo[]): string {
  const all = servers.length;
  const count = (is: (s: McpServerInfo) => boolean) => servers.filter(is).length;
  if (all === 0) return "none";
  const starting = count((s) => s.status === "pending");
  if (starting > 0) return `starting ${starting} of ${all}`;
  const need = count(needsYou);
  if (need > 0) return `${need} of ${all} ${need === 1 ? "needs" : "need"} you`;
  const off = count((s) => s.status === "disabled");
  return off > 0 ? `${all - off} of ${all}` : `${all}`;
}

const toolCount = (n: number) => (n === 0 ? "No tools" : `${n} ${n === 1 ? "tool" : "tools"}`);

/** Where a server was set up, in words; null for a place that has none. */
function fromWords(from: string | null, folder: string): string | null {
  if (from === "user") return "yours, in every folder";
  if (from === "local") return `yours, in ${folder}`;
  if (from === "project") return `from ${folder}'s .mcp.json`;
  if (from === "claudeai") return "from claude.ai";
  if (from === "plugin") return "from a plugin";
  return from === "managed" || from === "enterprise" ? "from your organization" : null;
}

type Said = McpState["said"];

/** What a server's row says under its name, and in which tone. */
function lineOf(s: McpServerInfo, said: Said, folder: string): { text: string; tone?: "error" | "waiting" } {
  const answer = said?.name === s.name ? said : null;
  if (answer && "error" in answer) return { text: answer.error, tone: "error" };
  if (s.status === "failed") return { text: s.error ?? "It didn't start", tone: "error" };
  if (s.status === "needs-auth")
    return { text: answer ? "Finish signing in in your browser" : "Needs you to sign in", tone: "waiting" };
  if (s.status === "pending") return { text: "Starting" };
  return { text: s.status === "disabled" ? `Off in ${folder}` : toolCount(s.tools.length) };
}

interface Shared {
  said: Said;
  folder: string;
  ask: (msg: McpAsk) => void;
}

function Line({ server, said, folder }: { server: McpServerInfo } & Omit<Shared, "ask">) {
  const { text, tone } = lineOf(server, said, folder);
  return (
    <span className="kd-mcp-line" data-tone={tone}>
      {text}
    </span>
  );
}

function Switch({ server, ask }: { server: McpServerInfo; ask: Shared["ask"] }) {
  const on = server.status !== "disabled";
  return (
    <button
      type="button"
      role="switch"
      className="kd-switch"
      aria-label={`Use ${server.name}`}
      aria-checked={on}
      onClick={() => ask({ type: "mcp-turn", name: server.name, on: !on })}
    />
  );
}

/** What a server that needs you is asked to do, or the page to sign in on once it has given one. */
function Mend({ server, said, ask }: { server: McpServerInfo } & Pick<Shared, "said" | "ask">) {
  const { name, status } = server;
  const signsIn = status === "needs-auth";
  if (signsIn && said?.name === name && "page" in said)
    return (
      <a className="kd-button" data-variant="secondary" href={said.page} target="_blank" rel="noopener">
        Open the page
      </a>
    );
  return (
    <Button variant="secondary" onClick={() => ask({ type: signsIn ? "mcp-sign-in" : "mcp-retry", name })}>
      {signsIn ? "Sign in" : "Try again"}
      <span className="kd-sr-only">: {name}</span>
    </Button>
  );
}

/** What a row under the list opens. */
function Way({ name, line, onOpen }: { name: string; line: string; onOpen: () => void }) {
  return (
    <button type="button" className="kd-mcp-server" onClick={onOpen}>
      <span className="kd-mcp-name">{name} ›</span> <span className="kd-mcp-line">{line}</span>
    </button>
  );
}

const Plugins = ({ onSettings }: Pick<McpMenuProps, "onSettings">) => (
  <Way name="Plugins" line="Find more, or turn one off, in Settings" onOpen={() => onSettings("Servers and plugins")} />
);

function ServerList(
  props: Shared & {
    servers: readonly McpServerInfo[];
    onOpen: (name: string) => void;
    onAdd: () => void;
    onSettings: McpMenuProps["onSettings"];
  },
) {
  const { servers, onOpen, onAdd, onSettings, ...shared } = props;
  // Those that need you first. The rest stay where they are, so a switch doesn't move away from under the pointer.
  const rows = [...servers.filter(needsYou), ...servers.filter((s) => !needsYou(s))];
  return (
    <>
      <div className="kd-mcp-head">
        <PopoverTitle className="kd-mcp-title">MCP servers</PopoverTitle>
        <span className="kd-mcp-note">this session</span>
      </div>
      {rows.length === 0 ? (
        <p className="kd-mcp-note">
          No MCP servers here. They give Claude tools such as a browser or your issue tracker.
        </p>
      ) : (
        <>
          <ul className="kd-mcp-rows">
            {rows.map((s) => (
              <li key={s.name}>
                <StatusRing state={RINGS[s.status]} size={14} />
                <button type="button" className="kd-mcp-server" onClick={() => onOpen(s.name)}>
                  <span className="kd-mcp-name">{s.name}</span> <Line server={s} {...shared} />
                </button>
                {needsYou(s) ? (
                  <Mend server={s} said={shared.said} ask={shared.ask} />
                ) : (
                  <Switch server={s} ask={shared.ask} />
                )}
              </li>
            ))}
          </ul>
          <p className="kd-mcp-note">Off holds for {shared.folder}, also in the terminal.</p>
        </>
      )}
      <div className="kd-mcp-ways">
        <Way name="Add a server" line="Paste its address or its command" onOpen={onAdd} />
        <Plugins onSettings={onSettings} />
        {!servers.some((s) => s.from === "claudeai") && (
          <Way
            name="Your claude.ai connectors"
            line="Come with Claude Code's login, in Settings"
            onOpen={() => onSettings("Accounts")}
          />
        )}
      </div>
    </>
  );
}

const DOES = { reads: "Only reads", changes: "Can change things" };

function Tools({ server }: { server: McpServerInfo }) {
  const [text, setText] = useState("");
  const query = text.trim().toLowerCase();
  const tools = server.tools.filter((t) => t.name.toLowerCase().includes(query));
  return (
    <>
      <label className="kd-mcp-find">
        <input
          type="search"
          aria-label="Find a tool"
          placeholder="Find a tool"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || text === "") return;
            // The first Esc is the field's, the next one the menu's.
            e.preventDefault();
            e.stopPropagation();
            setText("");
          }}
        />
        <Kbd keys={useKeys()("mcp.find")} />
      </label>
      {tools.length === 0 && <p className="kd-mcp-note">No tool matches “{text.trim()}”.</p>}
      <ul className="kd-mcp-tools">
        {tools.map((t) => (
          <li key={t.name}>
            <code>{t.name}</code>
            {t.does && <span className="kd-mcp-note">{DOES[t.does]}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}

function Server(props: Shared & { server: McpServerInfo; onBack: () => void }) {
  const { server, onBack, ...shared } = props;
  const from = fromWords(server.from, shared.folder);
  return (
    <>
      <div className="kd-mcp-head">
        <Button variant="quiet" kbd="⌫" onClick={onBack}>
          ‹ MCP servers
        </Button>
        <span className="kd-mcp-gap" />
        <Switch server={server} ask={shared.ask} />
      </div>
      <PopoverTitle className="kd-mcp-title">{server.name}</PopoverTitle>
      <p className="kd-mcp-note">
        <Line server={server} {...shared} />
        {/* Under a reason, which can be long; beside the few words of a server that works. */}
        {from && (needsYou(server) ? <span className="kd-mcp-from">{from}</span> : ` · ${from}`)}
      </p>
      {needsYou(server) && (
        <div>
          <Mend server={server} said={shared.said} ask={shared.ask} />
        </div>
      )}
      {server.tools.length > 0 && <Tools server={server} />}
    </>
  );
}

/** Adds a server for good, then starts it in this session. */
function AddServer(props: {
  cwd: string;
  folder: string;
  servers: readonly McpServerInfo[];
  said: Said;
  bridge: Pick<ServersBridge, "add">;
  ask: Shared["ask"];
  onBack: () => void;
  onSettings: McpMenuProps["onSettings"];
}) {
  const { cwd, folder, servers, said, bridge, ask, onBack, onSettings } = props;
  /** The one that is added, until the session has it. */
  const [starting, setStarting] = useState<string | null>(null);
  const { text, write, server, scope, pick, error, busy, add } = useAddServer(cwd, async (added, name) => {
    await bridge.add(added);
    ask({ type: "mcp-start", name });
    setStarting(name);
  });
  const isThere = servers.some((s) => s.name === starting);
  const back = useEffectEvent(onBack);
  useEffect(() => {
    if (isThere) back();
  }, [isThere]);
  const why = starting !== null && said?.name === starting && "error" in said ? said.error : error;
  const waits = busy || (starting !== null && !why);
  return (
    <>
      <div className="kd-mcp-head">
        <Button variant="quiet" kbd="⌫" onClick={onBack}>
          ‹ MCP servers
        </Button>
      </div>
      <PopoverTitle className="kd-mcp-title">Add a server</PopoverTitle>
      <form
        className="kd-mcp-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!waits) add();
        }}
      >
        <label className="kd-mcp-note" htmlFor="kd-mcp-add">
          Paste its address, its command, or the line from its page.
        </label>
        <input
          id="kd-mcp-add"
          className="kd-mcp-field"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            write(e.target.value);
            setStarting(null);
          }}
        />
        {why && (
          <p className="kd-mcp-note" data-tone="error" role="alert">
            {why}
          </p>
        )}
        {server && (!why || error) && (
          <>
            <p className="kd-mcp-note">
              <strong>{server.name}</strong> {meaning(server, scope)}
            </p>
            <Where scope={scope} folder={folder} shared="In .mcp.json" onPick={pick} />
          </>
        )}
        <span className="kd-mcp-does">
          <Button variant="primary" type="submit" kbd="↵" disabled={!server || waits}>
            {starting && waits ? `Starting ${starting}…` : waits ? "Adding…" : server ? `Add ${server.name}` : "Add"}
          </Button>
          <Button variant="quiet" onClick={onBack}>
            Cancel
          </Button>
        </span>
      </form>
      <div className="kd-mcp-ways">
        <Plugins onSettings={onSettings} />
      </div>
    </>
  );
}

interface McpMenuProps {
  mac: boolean;
  session: SessionSnapshot;
  ask: (msg: McpAsk) => void;
  /** Adds one to Claude Code's files. */
  bridge: Pick<ServersBridge, "add">;
  /** Opens Settings at a section. */
  onSettings: (section: string) => void;
}

/** The item and its menu for `session`, once its Claude Code has said which servers it has. */
export function McpMenu(props: McpMenuProps) {
  const { session, ...rest } = props;
  const { info, connected, settings, mcp } = session;
  if (info.state !== "running" || !connected || mcp.servers === null) return null;
  // Those on your own server start, sign in and are kept there.
  if (info.server) return null;
  // A teammate's pull request and a coordinator run without your servers.
  if (settings?.readOnly || settings?.coordinator) return null;
  return <Item servers={mcp.servers} said={mcp.said} cwd={info.cwd} {...rest} />;
}

function Item(
  props: Omit<McpMenuProps, "session"> & {
    servers: readonly McpServerInfo[];
    said: Said;
    /** The session's folder, which a server is turned off for. */
    cwd: string;
  },
) {
  const { mac, servers, said, cwd, ask, bridge, onSettings } = props;
  const chips = useKeys(mac);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const folder = cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? cwd;
  const server = servers.find((s) => s.name === name);
  const shared = { said, folder, ask };
  const show = (to: boolean) => {
    setOpen(to);
    if (!to) return;
    setName(null);
    setAdding(false);
    // Claude Code tells of no change by itself, so what shows may be old.
    ask({ type: "mcp-refresh" });
  };
  const turn = (to: string | null) => {
    setName(to);
    setAdding(false);
    // The button that had the focus goes away with its page.
    box.current?.focus();
  };
  const onKey = useEffectEvent((e: globalThis.KeyboardEvent) => {
    if (e.defaultPrevented || !isKey(e, "session.mcp", mac) || (!open && sheetOpen())) return;
    e.preventDefault();
    show(!open);
  });
  useEffect(() => {
    const press = (e: globalThis.KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  const onKeyDown = (e: KeyboardEvent) => {
    if (!server && !adding) return;
    if (e.key === "Backspace" && !(typing(e.target) || e.metaKey || e.ctrlKey || e.altKey)) turn(null);
    else if (server && isKey(e.nativeEvent, "mcp.find", mac)) box.current?.querySelector<HTMLElement>("input")?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const failed = servers.some((s) => s.status === "failed");
  const needs = servers.some(needsYou) && !servers.some((s) => s.status === "pending");
  const leave = (section: string) => {
    setOpen(false);
    onSettings(section);
  };
  return (
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger
        className="kd-session-menu-trigger kd-mcp-trigger"
        title={`MCP servers (${chips("session.mcp")})`}
      >
        {needs && <StatusRing state={failed ? "error" : "waiting"} size={12} />}
        <span>
          {needs ? <b>MCP</b> : "MCP"} {barWords(servers)}
        </span>
      </PopoverTrigger>
      <PopoverContent
        className="kd-mcp"
        side="top"
        align="end"
        sideOffset={4}
        initialFocus=".kd-mcp-page"
        onKeyDown={onKeyDown}
      >
        <div ref={box} className="kd-mcp-page" tabIndex={-1}>
          {server ? (
            <Server key={server.name} server={server} onBack={() => turn(null)} {...shared} />
          ) : adding ? (
            <AddServer onBack={() => turn(null)} onSettings={leave} {...{ cwd, folder, servers, said, bridge, ask }} />
          ) : (
            <ServerList servers={servers} onOpen={turn} onAdd={() => setAdding(true)} onSettings={leave} {...shared} />
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

// Configured MCP servers for an Antigravity session (issue #3062, Direction A): shows the count in the status bar
// and a popover listing servers from `~/.gemini/config/mcp_config.json` and the session folder's `.gemini/mcp.json`,
// without fake live status rings or toggles (ACP does not expose live MCP status/OAuth RPCs).

import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { type KeyboardEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import type { KeptServer, KeptServers, ServersBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { isKey, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { typing } from "../keys.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { meaning, useAddServer, Where } from "./add-server.js";
import "./mcp-menu.css";

interface AntigravityMcpMenuProps {
  mac: boolean;
  session: SessionSnapshot;
  bridge: Pick<ServersBridge, "list" | "add">;
  onSettings: (section: string) => void;
}

const folderName = (cwd: string) => cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? cwd;

function whereOf(server: KeptServer, folder: string): string {
  return server.folder === null ? "every folder" : `from ${folder}'s .gemini/mcp.json`;
}

function Way({ name, line, onOpen }: { name: string; line: string; onOpen: () => void }) {
  return (
    <button type="button" className="kd-mcp-server" onClick={onOpen}>
      <span className="kd-mcp-name">{name} ›</span> <span className="kd-mcp-line">{line}</span>
    </button>
  );
}

function AddServer(props: {
  cwd: string;
  folder: string;
  bridge: Pick<ServersBridge, "add">;
  onAdded: (next: KeptServers) => void;
  onBack: () => void;
  onSettings: (section: string) => void;
}) {
  const { cwd, folder, bridge, onAdded, onBack, onSettings } = props;
  const { text, write, server, scope, pick, error, busy, add } = useAddServer(
    cwd,
    async (added) => {
      const next = await bridge.add(added);
      onAdded(next);
      onBack();
    },
    { allowLocal: false },
  );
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
          if (!busy) add();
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
          onChange={(e) => write(e.target.value)}
        />
        {error && (
          <p className="kd-mcp-note" data-tone="error" role="alert">
            {error}
          </p>
        )}
        {server && !error && (
          <>
            <p className="kd-mcp-note">
              <strong>{server.name}</strong> {meaning(server, scope, "Antigravity")}
            </p>
            <Where scope={scope} folder={folder} shared="In .gemini/mcp.json" local={false} onPick={pick} />
          </>
        )}
        <span className="kd-mcp-does">
          <Button variant="primary" type="submit" kbd="↵" disabled={!server || busy}>
            {busy ? "Adding…" : server ? `Add ${server.name}` : "Add"}
          </Button>
          <Button variant="quiet" onClick={onBack}>
            Cancel
          </Button>
        </span>
      </form>
      <div className="kd-mcp-ways">
        <Way
          name="Servers and plugins"
          line="Manage or remove servers in Settings"
          onOpen={() => onSettings("Servers and plugins")}
        />
      </div>
    </>
  );
}

/** Status-bar MCP menu for an Antigravity session, showing servers configured in Antigravity's files. */
export function AntigravityMcpMenu(props: AntigravityMcpMenuProps) {
  const { session, ...rest } = props;
  const { info, connected, settings } = session;
  if (info.state !== "running" || !connected) return null;
  if (info.server) return null;
  if (settings?.readOnly || settings?.coordinator) return null;
  return <Item cwd={info.cwd} {...rest} />;
}

function Item(props: Omit<AntigravityMcpMenuProps, "session"> & { cwd: string }) {
  const { mac, cwd, bridge, onSettings } = props;
  const chips = useKeys(mac);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [kept, setKept] = useState<KeptServers | { error: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const folder = folderName(cwd);

  const refresh = useEffectEvent(() => {
    void bridge.list().then(setKept, (err: unknown) => setKept({ error: errorText(err) }));
  });

  useEffect(() => {
    refresh();
    const onFocus = () => refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const show = (to: boolean) => {
    setOpen(to);
    if (!to) return;
    setAdding(false);
    refresh();
  };

  const back = () => {
    setAdding(false);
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
    if (!adding) return;
    if (e.key === "Backspace" && !(typing(e.target) || e.metaKey || e.ctrlKey || e.altKey)) {
      back();
      e.preventDefault();
      e.stopPropagation();
    }
  };

  if (kept === null) return null;
  const servers = "error" in kept ? [] : kept.servers.filter((s) => s.folder === null || s.folder === cwd);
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
        <span>MCP {"error" in kept ? "error" : servers.length === 0 ? "none" : servers.length}</span>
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
          {adding ? (
            <AddServer cwd={cwd} folder={folder} bridge={bridge} onAdded={setKept} onBack={back} onSettings={leave} />
          ) : (
            <>
              <div className="kd-mcp-head">
                <PopoverTitle className="kd-mcp-title">MCP servers</PopoverTitle>
                <span className="kd-mcp-note">configured</span>
              </div>
              {"error" in kept ? (
                <p className="kd-mcp-note" data-tone="error" role="alert">
                  Can't read Antigravity's MCP servers: {kept.error}
                </p>
              ) : servers.length === 0 ? (
                <p className="kd-mcp-note">
                  No MCP servers configured. They give Antigravity tools such as a browser or your issue tracker.
                </p>
              ) : (
                <ul className="kd-mcp-rows">
                  {servers.map((s) => (
                    <li key={`${s.scope} ${s.folder} ${s.name}`}>
                      <div className="kd-mcp-server">
                        <span className="kd-mcp-name">{s.name}</span>
                        <span className="kd-mcp-line">
                          {s.runs} · {whereOf(s, folder)}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <p className="kd-mcp-note">
                Live status and auth live in <code>agy /mcp</code>. Changes apply to new sessions.
              </p>
              <div className="kd-mcp-ways">
                <Way name="Add a server" line="Paste its address or its command" onOpen={() => setAdding(true)} />
                <Way
                  name="Servers and plugins"
                  line="Manage or remove servers in Settings"
                  onOpen={() => leave("Servers and plugins")}
                />
              </div>
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

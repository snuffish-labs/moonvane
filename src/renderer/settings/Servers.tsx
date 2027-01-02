// Settings › Servers and plugins (plan LD12, board SE-servers): the MCP servers in Claude Code's own files, and one
// field that adds one. Plugins.tsx has the plugins. Claude Code makes each change, so a terminal has the same servers.

import { type ReactNode, useEffect, useState } from "react";
import type { KeptServer, KeptServers, ServersBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";
import { type AddsServer, meaning, useAddServer, Where } from "../mcp/add-server.js";

type ServerProvider = "claude" | "antigravity";

function AddServer({
  folder,
  provider,
  onAdd,
}: {
  folder: KeptServers["folder"];
  provider: ServerProvider;
  onAdd: AddsServer;
}) {
  const isAntigravity = provider === "antigravity";
  const { text, write, server, scope, pick, error, busy, add } = useAddServer(folder?.path ?? null, onAdd, {
    allowLocal: !isAntigravity,
  });
  return (
    <form
      className="kd-settings-row kd-server-add"
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <div className="kd-server-line">
        <input
          className="kd-settings-token"
          aria-label={isAntigravity ? "Add an Antigravity MCP server" : "Add an MCP server"}
          placeholder="Paste its address, its command, or the line from its page"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => write(e.target.value)}
        />
        <Button variant="primary" type="submit" kbd="↵" disabled={!server || busy}>
          {busy ? "Adding…" : server ? `Add ${server.name}` : "Add"}
        </Button>
      </div>
      {error && (
        <span className="kd-settings-note kd-settings-error" role="alert">
          {error}
        </span>
      )}
      {server && (
        <div className="kd-server-line">
          <span className="kd-settings-note kd-settings-text">
            <span>
              <strong>{server.name}</strong> {meaning(server, scope, isAntigravity ? "Antigravity" : "Claude")}
            </span>
          </span>
          <Where
            scope={scope}
            folder={folder?.name}
            shared={isAntigravity ? "Shared, in .gemini/mcp.json" : "Shared, in .mcp.json"}
            local={!isAntigravity}
            onPick={pick}
          />
        </div>
      )}
    </form>
  );
}

const nameOf = (folder: string) => folder.split("/").at(-1) ?? folder;

/** Where a server holds, in words. */
function whereOf({ scope, folder }: KeptServer, provider: ServerProvider): string {
  if (provider === "antigravity") {
    return folder === null
      ? "every folder (~/.gemini/config/mcp_config.json)"
      : `shared, in ${nameOf(folder)}'s .gemini/mcp.json`;
  }
  if (folder === null) return "every folder";
  return scope === "project" ? `shared, in ${nameOf(folder)}'s .mcp.json` : `only ${nameOf(folder)}`;
}

const Row = ({ children }: { children: ReactNode }) => <div className="kd-settings-row">{children}</div>;

export function Servers({ bridge, provider = "claude" }: { bridge: ServersBridge; provider?: ServerProvider }) {
  const isAntigravity = provider === "antigravity";
  const [kept, setKept] = useState<KeptServers | { error: string } | null>(null);
  const [removing, setRemoving] = useState<{ server: KeptServer; error?: string } | null>(null);
  useEffect(() => {
    const ask = () => void bridge.list().then(setKept, (err: unknown) => setKept({ error: errorText(err) }));
    ask();
    // A terminal may have added one meanwhile.
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, [bridge]);
  const remove = (server: KeptServer) => {
    setRemoving({ server });
    const { name, scope, folder } = server;
    bridge.remove({ name, scope, folder }).then(
      (next) => {
        setKept(next);
        setRemoving(null);
      },
      (err: unknown) => setRemoving({ server, error: errorText(err) }),
    );
  };
  if (kept === null) return <p className="kd-settings-note">Reading your MCP servers…</p>;
  if ("error" in kept) {
    return <p className="kd-settings-note kd-settings-error">Can't list your MCP servers: {kept.error}</p>;
  }
  const isGoing = (s: KeptServer) =>
    removing?.server.name === s.name && whereOf(removing.server, provider) === whereOf(s, provider);
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">{isAntigravity ? "Antigravity MCP servers" : "Claude MCP servers"}</h2>
      <div className="kd-settings-rows">
        <AddServer folder={kept.folder} provider={provider} onAdd={(server) => bridge.add(server).then(setKept)} />
        {kept.problems.map((problem) => (
          <Row key={problem}>
            <span className="kd-settings-note kd-settings-error">{problem}</span>
          </Row>
        ))}
        {kept.servers.length === 0 && (
          <Row>
            <span className="kd-settings-note">
              {isAntigravity
                ? "No Antigravity MCP servers yet. Kept in ~/.gemini/config/mcp_config.json or a folder's .gemini/mcp.json."
                : "No MCP servers yet. They give Claude tools such as a browser or your issue tracker."}
            </span>
          </Row>
        )}
        {kept.servers.map((s) => (
          <Row key={`${s.scope} ${s.folder} ${s.name}`}>
            <div className="kd-settings-text">
              <span className="kd-settings-label">{s.name}</span>
              <span className="kd-settings-note">
                <span className="kd-settings-file">{s.runs}</span> · {whereOf(s, provider)}
              </span>
              {isGoing(s) && removing?.error && (
                <span className="kd-settings-note kd-settings-error" role="alert">
                  {removing.error}
                </span>
              )}
            </div>
            <Button variant="quiet" disabled={isGoing(s) && !removing?.error} onClick={() => remove(s)}>
              Remove<span className="kd-sr-only">: {s.name}</span>
            </Button>
          </Row>
        ))}
      </div>
    </div>
  );
}

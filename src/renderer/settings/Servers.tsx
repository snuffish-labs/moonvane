// Settings › Servers and plugins (plan LD12, board SE-servers): the MCP servers in Claude Code's own files, and one
// field that adds one. Plugins.tsx has the plugins. Claude Code makes each change, so a terminal has the same servers.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, useEffect, useState } from "react";
import type { KeptServer, KeptServers, ServersBridge } from "../../shared/ipc.js";
import { type PastedServer, pastedServer, type ServerScope } from "../../shared/pasted-server.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";

type Read = { server: PastedServer | null } | { error: string };

function read(text: string): Read {
  try {
    return { server: pastedServer(text) };
  } catch (err) {
    return { error: errorText(err) };
  }
}

/** What adding the server means, said before it is added. */
function meaning({ config }: PastedServer, scope: ServerScope): string {
  const hasKeys = Object.keys((config.type === "stdio" ? config.env : config.headers) ?? {}).length > 0;
  const shares = hasKeys && scope === "project" ? " Everyone who has the project gets the keys in it." : "";
  if (config.type !== "stdio")
    return `on the web, at ${new URL(config.url).host}. It gets what Claude sends it.${shares}`;
  return `runs ${[config.command, ...config.args].join(" ")} on this computer, as you.${shares}`;
}

function Where(props: { scope: ServerScope; folder: string | undefined; onPick: (scope: ServerScope) => void }) {
  const { scope, folder, onPick } = props;
  const option = (value: ServerScope, label: string) => (
    // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
    <label className="kd-segment">
      <Radio value={value} className="kd-sr-only" />
      {label}
    </label>
  );
  return (
    <RadioGroup
      className="kd-segmented"
      aria-label="Where it holds"
      value={scope}
      onValueChange={(v) => onPick(v as ServerScope)}
    >
      {option("user", "Every folder")}
      {folder && option("local", `Only ${folder}`)}
      {folder && option("project", "Shared, in .mcp.json")}
    </RadioGroup>
  );
}

function AddServer({
  folder,
  onAdd,
}: {
  folder: KeptServers["folder"];
  onAdd: (server: Parameters<ServersBridge["add"]>[0]) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<ServerScope | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const now = read(text);
  const server = "server" in now ? now.server : null;
  // The line from a server's page can say where it holds; your own pick wins.
  const scope = folder ? (picked ?? server?.scope ?? "user") : "user";
  const error = refused ?? ("error" in now ? now.error : null);
  const add = () => {
    if (!server || busy) return;
    setBusy(true);
    onAdd({ text, scope, folder: folder?.path ?? null })
      .then(
        () => {
          setText("");
          setPicked(null);
        },
        (err: unknown) => setRefused(errorText(err)),
      )
      .finally(() => setBusy(false));
  };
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
          aria-label="Add an MCP server"
          placeholder="Paste its address, its command, or the line from its page"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setRefused(null);
          }}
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
      {server && !refused && (
        <div className="kd-server-line">
          <span className="kd-settings-note kd-settings-text">
            <span>
              <strong>{server.name}</strong> {meaning(server, scope)}
            </span>
          </span>
          <Where scope={scope} folder={folder?.name} onPick={setPicked} />
        </div>
      )}
    </form>
  );
}

const nameOf = (folder: string) => folder.split("/").at(-1) ?? folder;

/** Where a server holds, in words. */
function whereOf({ scope, folder }: KeptServer): string {
  if (folder === null) return "every folder";
  return scope === "project" ? `shared, in ${nameOf(folder)}'s .mcp.json` : `only ${nameOf(folder)}`;
}

const Row = ({ children }: { children: ReactNode }) => <div className="kd-settings-row">{children}</div>;

export function Servers({ bridge }: { bridge: ServersBridge }) {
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
  const isGoing = (s: KeptServer) => removing?.server.name === s.name && whereOf(removing.server) === whereOf(s);
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">MCP servers</h2>
      <div className="kd-settings-rows">
        <AddServer folder={kept.folder} onAdd={(server) => bridge.add(server).then(setKept)} />
        {kept.problems.map((problem) => (
          <Row key={problem}>
            <span className="kd-settings-note kd-settings-error">{problem}</span>
          </Row>
        ))}
        {kept.servers.length === 0 && (
          <Row>
            <span className="kd-settings-note">
              No MCP servers yet. They give Claude tools such as a browser or your issue tracker.
            </span>
          </Row>
        )}
        {kept.servers.map((s) => (
          <Row key={`${s.scope} ${s.folder} ${s.name}`}>
            <div className="kd-settings-text">
              <span className="kd-settings-label">{s.name}</span>
              <span className="kd-settings-note">
                <span className="kd-settings-file">{s.runs}</span> · {whereOf(s)}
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

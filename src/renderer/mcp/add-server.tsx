// Adding an MCP server from a pasted text (plan LD12), as Settings and a session's MCP menu both do.

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useState } from "react";
import type { ServersBridge } from "../../shared/ipc.js";
import { type PastedServer, pastedServer, type ServerScope } from "../../shared/pasted-server.js";
import { errorText } from "../error-text.js";

/** Adds what was pasted. `name`: what it will be called. */
export type AddsServer = (server: Parameters<ServersBridge["add"]>[0], name: string) => Promise<void>;

type Read = { server: PastedServer | null } | { error: string };

function read(text: string): Read {
  try {
    return { server: pastedServer(text) };
  } catch (err) {
    return { error: errorText(err) };
  }
}

/** Whether something in it can be a key: a variable or a header, or part of its address or its arguments. */
function mayHaveKeys(config: PastedServer["config"]): boolean {
  if (config.type === "stdio")
    return Object.keys(config.env ?? {}).length > 0 || config.args.some((a) => /key|token|secret|passw/i.test(a));
  const { search, username } = new URL(config.url);
  return Object.keys(config.headers ?? {}).length > 0 || search !== "" || username !== "";
}

const isHere = (url: string) => /^(localhost|127(\.\d+){3}|\[::1\])$/.test(new URL(url).hostname);

/** What adding the server means, said before it is added. */
export function meaning({ config }: PastedServer, scope: ServerScope, providerName = "Claude"): string {
  const shares = mayHaveKeys(config) && scope === "project" ? " Everyone who has the project gets the keys in it." : "";
  if (config.type !== "stdio")
    return `${isHere(config.url) ? "on this computer" : "on the web"}, at ${new URL(config.url).host}. It gets what ${providerName} sends it.${shares}`;
  return `runs ${[config.command, ...config.args].join(" ")} on this computer, as you.${shares}`;
}

/** Picks where a server holds. Without a folder that is every one. `shared`: what the project's file is called here. */
export function Where(props: {
  scope: ServerScope;
  folder: string | undefined;
  shared: string;
  local?: boolean;
  onPick: (scope: ServerScope) => void;
}) {
  const { scope, folder, shared, local = true, onPick } = props;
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
      {folder && local && option("local", `Only ${folder}`)}
      {folder && option("project", shared)}
    </RadioGroup>
  );
}

/** The field's text and what it names, where that holds, and adding it in `folder`. */
export function useAddServer(folder: string | null, onAdd: AddsServer, options?: { allowLocal?: boolean }) {
  const allowLocal = options?.allowLocal ?? true;
  const [text, setText] = useState("");
  /** Your pick holds only for the server it was made for, so the next one can't end up in a shared file by itself. */
  const [picked, setPicked] = useState<{ name: string; scope: ServerScope } | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const now = read(text);
  const server = "server" in now ? now.server : null;
  const suggested = server?.scope === "local" && !allowLocal ? undefined : server?.scope;
  // The line from a server's page can say where it holds; your own pick wins.
  const scope = folder === null ? "user" : (picked?.name === server?.name && picked?.scope) || suggested || "user";
  const add = () => {
    if (!server || busy) return;
    setBusy(true);
    setRefused(null);
    onAdd({ text, scope, folder }, server.name)
      .then(
        () => {
          setText("");
          setPicked(null);
        },
        (err: unknown) => setRefused(errorText(err)),
      )
      .finally(() => setBusy(false));
  };
  const write = (to: string) => {
    setText(to);
    setRefused(null);
    if (!to.trim()) setPicked(null);
  };
  const pick = (to: ServerScope) => {
    if (server) setPicked({ name: server.name, scope: to });
    setRefused(null);
  };
  const error = refused ?? ("error" in now ? now.error : null);
  return { text, write, server, scope, pick, error, busy, add };
}

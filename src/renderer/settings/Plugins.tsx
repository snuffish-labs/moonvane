// Settings › Servers and plugins (plan LD12, board SE-servers): the plugins Claude Code has, and one field that finds
// more or adds a marketplace.

import { useEffect, useState } from "react";
import type { FoundPlugin, KeptPlugin, KeptPlugins, PluginsBridge } from "../../shared/ipc.js";
import { isMarketplace } from "../../shared/marketplace.js";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";

/** `commit-commands@claude-plugins-official` is a name and its marketplace. */
function partsOf(id: string): { name: string; from: string } {
  const at = id.lastIndexOf("@");
  return at > 0 ? { name: id.slice(0, at), from: ` · from ${id.slice(at + 1)}` } : { name: id, from: "" };
}

/** Those that come with Claude Code can be turned off, but not removed. */
const isBuiltIn = ({ id }: KeptPlugin) => id.endsWith("@builtin");

/** Where a plugin holds, in words. */
function whereOf(plugin: KeptPlugin): string {
  const { scope, folder } = plugin;
  if (isBuiltIn(plugin)) return "comes with Claude Code";
  if (scope === "managed") return "from your organization";
  if (folder === null) return "every folder";
  const name = folder.split("/").at(-1);
  return scope === "project" ? `shared, in ${name}'s settings` : `only ${name}`;
}

const keyOf = (p: KeptPlugin) => `${p.scope} ${p.folder} ${p.id}`;

/** What is being changed, by its row, and why that failed. */
type Change = { row: string; error?: string } | null;

function Why({ change, row }: { change: Change; row: string }) {
  if (change?.row !== row || !change.error) return null;
  return (
    <span className="kd-settings-note kd-settings-error" role="alert">
      {change.error}
    </span>
  );
}

function PluginRow(props: { plugin: KeptPlugin; change: Change; onTurn: (on: boolean) => void; onRemove: () => void }) {
  const { plugin, change, onTurn, onRemove } = props;
  const { name, from } = partsOf(plugin.id);
  const busy = change !== null && !change.error;
  const has = plugin.has.length > 0 ? `${plugin.has.join(", ")}` : "Plugin";
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label">{name}</span>
        <span className="kd-settings-note">
          {has}
          {!isBuiltIn(plugin) && from} · {whereOf(plugin)}
        </span>
        <Why change={change} row={keyOf(plugin)} />
      </div>
      {plugin.scope !== "managed" && (
        <span className="kd-settings-buttons">
          {!isBuiltIn(plugin) && (
            <Button variant="quiet" disabled={busy} onClick={onRemove}>
              Remove<span className="kd-sr-only">: {name}</span>
            </Button>
          )}
          <button
            type="button"
            role="switch"
            className="kd-switch"
            aria-label={`Use ${name}`}
            aria-checked={plugin.on}
            disabled={busy}
            onClick={() => onTurn(!plugin.on)}
          />
        </span>
      )}
    </div>
  );
}

function FoundRow({ plugin, change, onAdd }: { plugin: FoundPlugin; change: Change; onAdd: () => void }) {
  const { name, from } = partsOf(plugin.id);
  const installs = plugin.installs === null ? "" : ` · ${plugin.installs.toLocaleString("en-US")} installs`;
  const busy = change !== null && !change.error;
  return (
    <div className="kd-settings-row">
      <div className="kd-settings-text">
        <span className="kd-settings-label">{name}</span>
        <span className="kd-settings-note">
          {plugin.about}
          {from}
          {installs}
        </span>
        <Why change={change} row={plugin.id} />
      </div>
      <Button variant="secondary" disabled={busy} onClick={onAdd}>
        {busy && change.row === plugin.id ? "Adding…" : "Add"}
        <span className="kd-sr-only">: {name}</span>
      </Button>
    </div>
  );
}

/** How many more there are to find, or that a marketplace is needed first. */
function offerOf({ available, marketplaces }: KeptPlugins): string {
  if (marketplaces.length === 0) return "No marketplace yet";
  const places = marketplaces.length === 1 ? "1 marketplace" : `${marketplaces.length} marketplaces`;
  return `${available.toLocaleString("en-US")} in ${places}`;
}

/** The plugins `words` finds, asked again as they change. */
function useFound(bridge: PluginsBridge, words: string, kept: unknown): FoundPlugin[] | { error: string } | null {
  const [found, setFound] = useState<{ words: string; answer: FoundPlugin[] | { error: string } } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: one that was just added is no longer among those found.
  useEffect(() => {
    if (!words) return;
    let current = true;
    const show = (answer: FoundPlugin[] | { error: string }) => current && setFound({ words, answer });
    bridge.find(words).then(show, (err: unknown) => show({ error: errorText(err) }));
    return () => {
      current = false;
    };
  }, [bridge, words, kept]);
  // Those of the words before stay until the next come, so the list doesn't blink with every letter.
  return words && found ? found.answer : null;
}

const MARKETPLACE = "marketplace";

export function Plugins({ bridge }: { bridge: PluginsBridge }) {
  const [kept, setKept] = useState<KeptPlugins | { error: string } | null>(null);
  const [text, setText] = useState("");
  const [change, setChange] = useState<Change>(null);
  const source = text.trim();
  const isSource = isMarketplace(source);
  const found = useFound(bridge, isSource ? "" : source, kept);
  useEffect(() => {
    const ask = () => void bridge.list().then(setKept, (err: unknown) => setKept({ error: errorText(err) }));
    ask();
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, [bridge]);
  const act = (row: string, work: Promise<KeptPlugins>, then?: () => void) => {
    setChange({ row });
    work.then(
      (next) => {
        setKept(next);
        setChange(null);
        then?.();
      },
      (err: unknown) => setChange({ row, error: errorText(err) }),
    );
  };
  if (kept === null) return <p className="kd-settings-note">Reading your plugins…</p>;
  if ("error" in kept) {
    return <p className="kd-settings-note kd-settings-error">Can't list your plugins: {kept.error}</p>;
  }
  const busy = change !== null && !change.error;
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Plugins</h2>
      <div className="kd-settings-rows">
        <form
          className="kd-settings-row kd-server-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (isSource && !busy) act(MARKETPLACE, bridge.addMarketplace(source), () => setText(""));
          }}
        >
          <div className="kd-server-line">
            <input
              className="kd-settings-token"
              aria-label="Find a plugin or add a marketplace"
              placeholder="Find a plugin, or paste a marketplace such as owner/repo"
              autoComplete="off"
              spellCheck={false}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                if (!busy) setChange(null);
              }}
            />
            {isSource ? (
              <Button variant="primary" type="submit" kbd="↵" disabled={busy}>
                {busy && change.row === MARKETPLACE ? "Adding…" : "Add marketplace"}
              </Button>
            ) : (
              <span className="kd-settings-note">{offerOf(kept)}</span>
            )}
          </div>
          <Why change={change} row={MARKETPLACE} />
          {found && "error" in found && <span className="kd-settings-note kd-settings-error">{found.error}</span>}
          {found && !("error" in found) && (
            <span className="kd-settings-note" role="status">
              {found.length === 0
                ? `No other plugin has “${source}”.`
                : "A plugin runs on this computer, as you. Add only one you trust."}
            </span>
          )}
        </form>
        {found &&
          !("error" in found) &&
          found.map((p) => (
            <FoundRow key={p.id} plugin={p} change={change} onAdd={() => act(p.id, bridge.add(p.id))} />
          ))}
        {!found && kept.plugins.length === 0 && (
          <div className="kd-settings-row">
            <span className="kd-settings-note">
              No plugins yet. They add commands, skills and servers to Claude Code.
            </span>
          </div>
        )}
        {!found &&
          kept.plugins.map((p) => (
            <PluginRow
              key={keyOf(p)}
              plugin={p}
              change={change}
              onTurn={(on) => act(keyOf(p), bridge.turn(p, on))}
              onRemove={() => act(keyOf(p), bridge.remove(p))}
            />
          ))}
      </div>
    </div>
  );
}

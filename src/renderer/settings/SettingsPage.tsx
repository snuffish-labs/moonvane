// Settings in the main window (plan SE2): what SettingsView shows and changes, asked of main.

import { useCallback, useEffect, useState } from "react";
import type { DefaultEffort, Project, SettingsSnapshot } from "../../shared/ipc.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { Accounts } from "./Accounts.js";
import { Plugins } from "./Plugins.js";
import { type SettingsAt, topOf } from "./place.js";
import { Servers } from "./Servers.js";
import { SettingsView } from "./SettingsView.js";
import { YourServer } from "./YourServer.js";

export function SettingsPage(props: {
  at: SettingsAt;
  onAt: (change: (was: SettingsAt) => SettingsAt) => void;
  onBack: () => void;
  onLibrary: () => void;
  mac: boolean;
  /** Opens a session, such as one on your server that needs you. */
  onShow: (session: string) => void;
}) {
  const [settings, setSettings] = useState<SettingsSnapshot | null>(null);
  const [projects, setProjects] = useState<Project[] | { error: string } | null>(null);
  useEffect(() => {
    const listen = () => bridge().settings.onChange(setSettings);
    let stop = listen();
    // Claude Code's file may have changed in the CLI meanwhile.
    const again = () => {
      stop();
      stop = listen();
    };
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener("focus", again);
      stop();
    };
  }, []);
  useEffect(() => {
    bridge()
      .settings.projects()
      .then(setProjects, (err: unknown) => setProjects({ error: errorText(err) }));
  }, []);
  const claude = settings?.claude;
  const effort = useDefaultEffort(claude);
  const { onAt } = props;
  const toServer = useCallback(() => onAt(() => topOf("server")), [onAt]);
  if (!settings) return null;
  return (
    <SettingsView
      {...props}
      settings={settings}
      effort={effort}
      onChange={(key, value) => bridge().settings.set(key, value)}
      onRemoveRule={(list, rule) => bridge().settings.removeRule(list, rule)}
      onRemoveAlways={(repository, key) => bridge().settings.removeAlways(repository, key)}
      onPutAlways={(repository, pattern, was) => bridge().settings.putAlways(repository, pattern, was)}
      onForgetFolder={(cwd) => bridge().settings.forgetFolder(cwd)}
      optOut={bridge().settings}
      onAction={(action) => bridge().settings[action]()}
      onForgetTour={() => bridge().tour.forget()}
      accounts={
        <Accounts
          defaultProvider={settings.defaultProvider}
          onDefaultProvider={(provider) => bridge().settings.set("defaultProvider", provider)}
          providers={bridge().providers}
          claude={bridge().settings.claude}
          claudeLogin={settings.claudeLogin}
          onClaudeLogin={(on) => bridge().settings.set("claudeLogin", on ? "on" : "off")}
          devOps={bridge().settings.devOps}
          gitHub={bridge().settings.gitHub}
          tracked={settings.trackedRepositories}
          team={settings.team}
          follow={bridge().settings.follow}
        />
      }
      servers={
        <>
          <Servers bridge={bridge().settings.servers} />
          <Servers provider="antigravity" bridge={bridge().settings.antigravityServers} />
          <Plugins bridge={bridge().settings.plugins} />
        </>
      }
      server={
        <YourServer
          bridge={bridge().settings.ownServer}
          onAddress={(address) => bridge().settings.set("serverAddress", address)}
          onShow={props.onShow}
          isAt={props.at.section === "server" && props.at.query.trim() === ""}
          isSearched={props.at.query.trim() !== ""}
          onTop={toServer}
        />
      }
      library={bridge().templates}
      keyBridge={bridge().settings}
      phone={bridge().settings.phone}
      projects={projects}
      onSetProject={(path, key, value) => bridge().settings.setProject(path, key, value).then(setProjects)}
      onAbout={() => bridge().settings.about()}
    />
  );
}

/**
 * The default model's effort, read again with each change to Claude Code's settings. The one shown stays meanwhile,
 * unless another model was picked.
 */
function useDefaultEffort(claude: SettingsSnapshot["claude"] | undefined) {
  const [read, setRead] = useState<{ model: string | null; effort: DefaultEffort | { error: string } } | null>(null);
  const model = claude && !("error" in claude) ? claude.model : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `claude` is new with each change, also one of the effort.
  useEffect(() => {
    if (model === undefined) return;
    let current = true;
    const show = (effort: DefaultEffort | { error: string }) => current && setRead({ model, effort });
    bridge()
      .settings.effort()
      .then(show, (err: unknown) => show({ error: errorText(err) }));
    return () => {
      current = false;
    };
  }, [claude, model]);
  return read?.model === model ? (read?.effort ?? null) : null;
}

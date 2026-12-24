// Settings in the main window (plan SE2): what SettingsView shows and changes, asked of main.

import { useEffect, useState } from "react";
import type { Project, SettingsSnapshot } from "../../shared/ipc.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { Accounts } from "./Accounts.js";
import type { SettingsAt } from "./place.js";
import { SettingsView } from "./SettingsView.js";

export function SettingsPage(props: {
  at: SettingsAt;
  onAt: (change: (was: SettingsAt) => SettingsAt) => void;
  onBack: () => void;
  mac: boolean;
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
  if (!settings) return null;
  return (
    <SettingsView
      {...props}
      settings={settings}
      onChange={(key, value) => bridge().settings.set(key, value)}
      onRemoveRule={(list, rule) => bridge().settings.removeRule(list, rule)}
      onForgetFolder={(cwd) => bridge().settings.forgetFolder(cwd)}
      optOut={bridge().settings}
      onAction={(action) => bridge().settings[action]()}
      accounts={
        <Accounts
          claude={bridge().settings.claude}
          devOps={bridge().settings.devOps}
          team={settings.team}
          follow={bridge().settings.follow}
        />
      }
      phone={bridge().settings.phone}
      projects={projects}
      onSetProject={(path, key, value) => bridge().settings.setProject(path, key, value).then(setProjects)}
      onAbout={() => bridge().settings.about()}
    />
  );
}

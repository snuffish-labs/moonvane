// The Settings window's page (plan M2): a second entry of MoonVane's renderer build, served as app://kladler/settings.html.

import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { errorText } from "../error-text.js";
import "../../ui/fonts.js";
import "../../ui/tokens.css";
import "../../ui/components.css";
import "../../ui/spark.css";
import "./settings.css";
import type { Project, SettingsSnapshot } from "../../shared/ipc.js";
import { bridge } from "../bridge.js";
import { ErrorBoundary } from "../ErrorBoundary.js";
import { Accounts } from "./Accounts.js";
import { SettingsView } from "./SettingsView.js";

const mac = navigator.userAgent.includes("Macintosh");

function App() {
  const [settings, setSettings] = useState<SettingsSnapshot | null>(null);
  // Each find from the palette starts the view afresh on its search.
  const [find, setFind] = useState({ text: "", n: 0 });
  const [projects, setProjects] = useState<Project[] | { error: string } | null>(null);
  useEffect(() => bridge().settings.onChange(setSettings), []);
  useEffect(() => {
    bridge()
      .settings.projects()
      .then(setProjects, (err: unknown) => setProjects({ error: errorText(err) }));
  }, []);
  useEffect(() => bridge().settings.onFind((text) => setFind((f) => ({ text, n: f.n + 1 }))), []);
  if (!settings) return null;
  return (
    <SettingsView
      key={find.n}
      find={find.text}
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
      mac={mac}
    />
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("The Settings page has no #root");
createRoot(root).render(
  <StrictMode>
    <ErrorBoundary view="Settings">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

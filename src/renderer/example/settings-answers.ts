// Settings in the example: a change is kept in the example's own page and shows in it, as main would have it, and is
// gone with the frame. Nothing of it reaches the settings you have.

import { patternKind } from "@moonvane/core/patterns";
import type { GitHubState } from "@moonvane/github/protocol";
import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import { DEFAULT_KEYS } from "../../shared/default-keys.js";
import type { KeptPlugins, MoonVaneBridge, SettingKey, SettingsSnapshot } from "../../shared/ipc.js";
import { pastedServer } from "../../shared/pasted-server.js";
import type { PhoneState } from "../../shared/phone.js";
import { codeLookOf, DEFAULT_SETTINGS, type Settings, vimOf } from "../../shared/settings.js";
import { isDark, wearOwn } from "./look.js";
import { works } from "./phone-data.js";
import {
  antigravityServers,
  claudeAccount,
  devOpsAccount,
  effort,
  foundPlugins,
  gitHubRepositories,
  gitHubState,
  plugins,
  projects,
  servers,
  settings,
  teams,
} from "./settings-data.js";

/** Tells who listens what `read` gives, now and at each `tell`. */
function told<T>(read: () => T) {
  const all = new Set<(value: T) => void>();
  return {
    on: (fn: (value: T) => void) => {
      all.add(fn);
      fn(read());
      return () => void all.delete(fn);
    },
    tell: () => {
      for (const fn of all) fn(read());
    },
  };
}

type Asked = {
  claude?: ClaudeAccountState;
  phone?: PhoneState;
  /** After each change, for what else main does then. */
  onSaved?: (now: Settings) => void;
};

const phoneOff: PhoneState = { tailscale: "off", address: { state: "waiting" }, code: null, phones: [] };

/** Has the example's bridge keep and tell what Settings changes. Gives what changes the phones from outside it. */
export function answerSettings(
  bridge: MoonVaneBridge,
  { claude = claudeAccount, phone = phoneOff, onSaved }: Asked = {},
) {
  let now: SettingsSnapshot = settings;
  // With the keys as they are bound in the window.
  bridge.settings.onChange((given) => {
    now = { ...given, phone: phone.tailscale !== "off" };
  })();
  let level = effort.level;
  let account = claude;
  let its = phone;
  let folders = projects.map((p, i) => ({ ...p, lastUsed: Date.now() - (i + 1) * 3_600_000 }));

  let itsServers = servers;
  let itsAntigravityServers = antigravityServers;
  let itsPlugins = plugins;
  const pluginsAre = (all: KeptPlugins["plugins"]) => {
    itsPlugins = { ...itsPlugins, plugins: all };
    return itsPlugins;
  };

  const snapshot = told(() => now);
  const vim = told(() => ({ ...vimOf(now), keys: now.keyMap }));
  const code = told(() => codeLookOf(now));
  const spinner = told(() => now.workingSpinner);
  const warning = told(() => now.usageWarning);
  const handoffAt = told(() => now.handoffAt);
  const phones = told(() => its);
  let onGitHub = gitHubState();
  const gitHub = told(() => onGitHub);
  const usesGitHub = (state: GitHubState) => {
    onGitHub = state;
    gitHub.tell();
  };
  const save = (change: Partial<SettingsSnapshot>) => {
    now = { ...now, ...change };
    const { theme, accent, density, codeFont } = change;
    wearOwn({
      ...(theme && { theme }),
      ...(accent && { accent }),
      ...(density && { density }),
      ...(codeFont && { codeFont }),
    });
    for (const { tell } of [snapshot, vim, code, spinner, warning, handoffAt]) tell();
    onSaved?.(now);
  };
  const phoneIs = (change: Partial<PhoneState>) => {
    its = { ...its, ...change };
    phones.tell();
  };
  const inClaude = (change: Partial<Exclude<SettingsSnapshot["claude"], { error: string }>>) => {
    if (!("error" in now.claude)) save({ claude: { ...now.claude, ...change } });
  };

  bridge.onVimKeys = vim.on;
  bridge.onCodeLook = code.on;
  bridge.onWorkingSpinner = spinner.on;
  bridge.onUsageWarning = warning.on;
  bridge.onHandoffAt = handoffAt.on;
  bridge.toggleTheme = async () => save({ theme: isDark() ? "latte" : "mocha" });
  /** One of MoonVane's own settings. */
  const setOwn = (key: SettingKey | "serverAddress", value: string | null) => {
    save({ [key]: keptAs(key, value) });
    if (key === "phone") phoneIs(value === "on" ? { tailscale: "running", address: works } : phoneOff);
  };
  Object.assign(bridge.settings, {
    onChange: snapshot.on,
    set: async (key, value) => {
      // The window's zoom is main's, for every frame in it at once.
      if (key === "textSize") throw new Error("This is an example: it keeps the text size of your window.");
      if (key === "launchAtLogin") return save({ launchAtLogin: value === "on" });
      if (key === "model" || key === "defaultMode") return inClaude({ [key]: value });
      if (key === "effort") {
        level = value;
        // The page reads it again with each change of Claude Code's file.
        return inClaude({});
      }
      setOwn(key, value);
    },
    effort: async () => ({ ...effort, model: modelName(now) ?? effort.model, level }),
    removeRule: async (list, rule) => {
      if (!("error" in now.claude))
        inClaude({ rules: { ...now.claude.rules, [list]: now.claude.rules[list].filter((r) => r !== rule) } });
    },
    removeAlways: async (repository, key) =>
      save({
        always: { ...now.always, [repository]: (now.always[repository] ?? []).filter((kind) => kind.key !== key) },
      }),
    putAlways: async (repository, pattern, was) => {
      const kind = patternKind(pattern);
      if (!kind) throw new Error("Write a command's first words, then * for anything after them, such as gh pr *.");
      const kept = (now.always[repository] ?? []).filter((one) => one.key !== kind.key);
      const at = kept.findIndex((one) => one.key === was);
      save({
        always: { ...now.always, [repository]: at < 0 ? [...kept, kind] : kept.with(at, kind) },
      });
    },
    forgetFolder: async (cwd) => save({ trustedFolders: without(now.trustedFolders, cwd) }),
    bindKey: async (id, key) => save({ keyMap: { ...now.keyMap, [id]: key ?? DEFAULT_KEYS[id] } }),
    listenForKey: async () => undefined,
    resetKeyMap: async () => save({ keyMap: DEFAULT_KEYS }),
    repos: async () => REPOS,
    neverRead: async (key) => {
      const name = REPOS.find((r) => r.key === key)?.name ?? key;
      save({ neverRead: { ...now.neverRead, [key]: name } });
    },
    readAgain: async (key) => save({ neverRead: without(now.neverRead, key) }),
    follow: async (team) => save({ team }),
    // These end outside the window: in the file manager and on the clipboard.
    revealLogs: async () => undefined,
    openLibraryFolder: async () => undefined,
    copyDiagnostics: async () => undefined,
    projects: async () => folders,
    setProject: async (path, key, value) => {
      folders = folders.map((p) => {
        if (p.path !== path) return p;
        if (key === "newWorktree") return { ...p, newWorktree: value === "on" };
        return { ...p, overrides: { ...p.overrides, [key]: value && { value, file: "settings.local.json" } } };
      });
      return folders;
    },
    servers: {
      list: async () => itsServers,
      add: async ({ text, scope, folder }) => {
        const added = pastedServer(text);
        if (!added) throw new Error("Paste a server first.");
        const { name, config } = added;
        const runs = config.type === "stdio" ? [config.command, ...config.args].join(" ") : config.url;
        const kept = { name, scope, folder: scope === "user" ? null : folder, runs };
        itsServers = { ...itsServers, servers: [...itsServers.servers, kept] };
        return itsServers;
      },
      remove: async ({ name }) => {
        itsServers = { ...itsServers, servers: itsServers.servers.filter((s) => s.name !== name) };
        return itsServers;
      },
    },
    antigravityServers: {
      list: async () => itsAntigravityServers,
      add: async ({ text, scope, folder }) => {
        const added = pastedServer(text);
        if (!added) throw new Error("Paste a server first.");
        const { name, config } = added;
        const runs = config.type === "stdio" ? [config.command, ...config.args].join(" ") : config.url;
        const kept = { name, scope, folder: scope === "user" ? null : folder, runs };
        itsAntigravityServers = { ...itsAntigravityServers, servers: [...itsAntigravityServers.servers, kept] };
        return itsAntigravityServers;
      },
      remove: async ({ name }) => {
        itsAntigravityServers = {
          ...itsAntigravityServers,
          servers: itsAntigravityServers.servers.filter((s) => s.name !== name),
        };
        return itsAntigravityServers;
      },
    },
    plugins: {
      list: async () => itsPlugins,
      find: async (words) =>
        foundPlugins.filter((p) => p.id.includes(words) && !itsPlugins.plugins.some(({ id }) => id === p.id)),
      add: async (id) =>
        pluginsAre([...itsPlugins.plugins, { id, scope: "user", folder: null, on: true, has: ["1 command"] }]),
      turn: async ({ id }, on) => pluginsAre(itsPlugins.plugins.map((p) => (p.id === id ? { ...p, on } : p))),
      remove: async ({ id }) => pluginsAre(itsPlugins.plugins.filter((p) => p.id !== id)),
      addMarketplace: async (source) => {
        itsPlugins = { ...itsPlugins, marketplaces: [...itsPlugins.marketplaces, source] };
        return itsPlugins;
      },
    },
    claude: {
      account: async () => account,
      setToken: async () => {
        account = claudeAccount;
        return account;
      },
      clearToken: async () => {
        account = { state: "signed-out" };
        return account;
      },
      checkLogin: async () => undefined,
      connectors: async () => 5,
    },
    devOps: {
      ...bridge.settings.devOps,
      account: async () => devOpsAccount,
      teams: async () => ({ teams, failures: [] }),
    },
    gitHub: {
      onChange: gitHub.on,
      use: async () => usesGitHub(gitHubState()),
      stop: async () => usesGitHub({ state: "off" }),
      repositories: async () => gitHubRepositories(),
      track: async ({ id, name }) => save({ trackedRepositories: { ...now.trackedRepositories, [id]: name } }),
      stopTracking: async (id) => save({ trackedRepositories: without(now.trackedRepositories, id) }),
    },
    phone: {
      ...bridge.settings.phone,
      onChange: phones.on,
      look: async () => undefined,
      offer: async () => phoneIs({ code: { code: "7QK4-M2XD", until: Date.now() + 120_000 } }),
      withdraw: async () => phoneIs({ code: null }),
      remove: async (id) => phoneIs({ phones: its.phones.filter((p) => p.id !== id) }),
    },
  } satisfies Partial<MoonVaneBridge["settings"]>);
  return { phoneIs };
}

const without = (all: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));
/**
 * What a row picks as text, as the settings have it. Main's `changeOf` does this with checks, and would take them all
 * into what the window loads first.
 */
function keptAs(key: SettingKey | "serverAddress", value: string | null) {
  const was = key in DEFAULT_SETTINGS ? DEFAULT_SETTINGS[key as keyof Settings] : undefined;
  if (typeof was === "boolean") return value === "on";
  if (typeof was !== "number") return value;
  if (value === "off") return key === "usageWarning" ? null : 0;
  return Number(value);
}
/** The model that new sessions start with, as Claude Code calls it, when another than the example's was picked. */
const modelName = ({ claude }: SettingsSnapshot) =>
  "error" in claude ? undefined : { sonnet: "Sonnet 5", haiku: "Haiku 4.5" }[claude.model ?? ""];
const REPOS = ["shop-web", "shop-api"].map((name) => ({ key: `contoso/${name}`, name: `contoso / shop / ${name}` }));

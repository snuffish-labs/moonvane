// Settings in the example: a change is kept in the example's own page and shows in it, as main would have it, and is
// gone with the frame. Nothing of it reaches the settings you have.

import type { ClaudeAccountState } from "../../main/settings/claude-token.js";
import { rebind } from "../../main/settings/key-map.js";
import type { MoonVaneBridge, SettingKey, SettingsSnapshot } from "../../shared/ipc.js";
import { DEFAULT_KEY_MAP, KEY_ROWS, type KeyRow } from "../../shared/key-map.js";
import type { PhoneState } from "../../shared/phone.js";
import { changeOf, codeLookOf, otherTheme, type Settings, vimOf } from "../../shared/settings.js";
import { isDark, wearOwn } from "./look.js";
import { claudeAccount, devOpsAccount, effort, projects, settings, teams } from "./settings-data.js";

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
const isKeyRow = (key: string): key is KeyRow => key in KEY_ROWS;

/** Has the example's bridge keep and tell what Settings changes. */
export function answerSettings(
  bridge: MoonVaneBridge,
  { claude = claudeAccount, phone = phoneOff, onSaved }: Asked = {},
) {
  let now: SettingsSnapshot = settings;
  // With the leader, hint and command line keys as they are bound in the window.
  bridge.settings.onChange((given) => {
    now = given;
  })();
  let level = effort.level;
  let account = claude;
  let its = phone;
  let folders = projects.map((p, i) => ({ ...p, lastUsed: Date.now() - (i + 1) * 3_600_000 }));

  const snapshot = told(() => now);
  const vim = told(() => ({ ...vimOf(now), keys: now.keyMap }));
  const code = told(() => codeLookOf(now));
  const spinner = told(() => now.workingSpinner);
  const warning = told(() => now.usageWarning);
  const phones = told(() => its);
  const save = (change: Partial<SettingsSnapshot>) => {
    now = { ...now, ...change };
    const { theme, accent, density, codeFont } = change;
    wearOwn({
      ...(theme && { theme }),
      ...(accent && { accent }),
      ...(density && { density }),
      ...(codeFont && { codeFont }),
    });
    for (const { tell } of [snapshot, vim, code, spinner, warning]) tell();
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
  bridge.toggleTheme = async () => save({ theme: otherTheme(isDark()) });
  /** One of MoonVane's own settings, as main checks and keeps it. */
  const setOwn = (key: SettingKey, value: string | null) => {
    if (isKeyRow(key)) return save({ keyMap: rebind(now.keyMap, key, value) });
    save(changeOf(key, value, now));
    if (key === "phone")
      phoneIs(value === "on" ? { tailscale: "running", address: { state: "works", host: HOST } } : phoneOff);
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
    forgetFolder: async (cwd) => save(changeOf("forgetFolder", cwd, now)),
    resetKeyMap: async () => save({ keyMap: DEFAULT_KEY_MAP }),
    repos: async () => REPOS,
    neverRead: async (key) => {
      const name = REPOS.find((r) => r.key === key)?.name ?? key;
      save({ neverRead: { ...now.neverRead, [key]: name } });
    },
    readAgain: async (key) => save(changeOf("readAgain", key, now)),
    follow: async (team) => save({ team }),
    // Both end outside the window: in the file manager and on the clipboard.
    revealLogs: async () => undefined,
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
    },
    devOps: {
      ...bridge.settings.devOps,
      account: async () => devOpsAccount,
      teams: async () => ({ teams, failures: [] }),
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
}

/** The model that new sessions start with, as Claude Code calls it, when another than the example's was picked. */
const modelName = ({ claude }: SettingsSnapshot) =>
  "error" in claude ? undefined : { sonnet: "Sonnet 5", haiku: "Haiku 4.5" }[claude.model ?? ""];
const HOST = "studio-mac.example.ts.net";
const REPOS = ["shop-web", "shop-api"].map((name) => ({ key: `contoso/${name}`, name: `contoso / shop / ${name}` }));

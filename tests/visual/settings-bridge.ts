import type { Project, SettingsSnapshot } from "../../src/shared/ipc.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";

const settings: SettingsSnapshot = {
  ...DEFAULT_SETTINGS,
  trustedFolders: { "/home/me/Projects/shop-api": "fingerprint" },
  file: "~/.config/moonvane/settings.json",
  launchAtLogin: false,
  keyMap: { leader: "Space", hints: "f", command: ":" },
  keysFile: "~/.config/moonvane/keys.json",
  claude: {
    model: "opus",
    defaultMode: "plan",
    rules: { allow: ["Bash(npm test)", "Read(./docs/**)"], ask: [], deny: ["Bash(rm -rf:*)"] },
  },
};
const projects: Project[] = [
  {
    path: "/home/me/Projects/shop-api",
    name: "shop-api",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: { value: "sonnet", file: "settings.local.json" }, defaultMode: null },
  },
  {
    path: "/home/me/Projects/kladler",
    name: "kladler",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: null, defaultMode: null },
  },
];

/** Main's side of `window.moonvane` for the Settings page: these answers, and nothing changes. */
export const settingsStub = `(() => {
  const settings = ${JSON.stringify(settings)};
  const projects = ${JSON.stringify(projects)}.map((p) => ({ ...p, lastUsed: Date.now() - 3600000, sessions: 1 }));
  window.moonvane = {
    settings: {
      onChange(fn) { fn(settings); return () => {}; },
      onFind() { return () => {}; },
      set: async () => {},
      repos: async () => [],
      pickRepoCheckout: async () => null,
      clearRepoCheckout: async () => {},
      projects: async () => projects,
      setProject: async () => projects,
      claude: {
        account: async () => ({
          state: "signed-in",
          via: "keychain",
          account: { email: "sam@example.com", organization: null, subscriptionType: "max" },
        }),
        setToken: async () => ({ state: "signed-out" }),
        clearToken: async () => ({ state: "signed-out" }),
      },
      devOps: { account: async () => ({ state: "signed-out" }) },
    },
  };
})()`;

import type { TeamChoices } from "@moonvane/azure-devops/protocol";
import type { Page } from "playwright-core";
import type { Project, SettingsSnapshot } from "../../src/shared/ipc.js";
import type { PhoneState } from "../../src/shared/phone.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";
import { installBridge, windowReady } from "./bridge.js";
import { railData } from "./rail-data.js";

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
    newWorktree: true,
  },
  {
    path: "/home/me/Projects/kladler",
    name: "kladler",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: null, defaultMode: null },
    newWorktree: false,
  },
];

const shop = { organization: "contoso", projectId: "p1", project: "shop" };
const teams: TeamChoices["teams"] = [
  { ...shop, id: "t1", name: "Payments", yours: { sprint: "Sprint 51", people: 6 } },
  { ...shop, id: "t2", name: "Checkout", yours: { sprint: "Sprint 51", people: 5 } },
  { ...shop, id: "t3", name: "Platform", yours: { sprint: null, people: 4 } },
];

/** Main's side of `window.moonvane.settings`, over the window's own: these answers, and nothing changes. */
export const settingsStubWith = (phone: PhoneState, phoneOn: boolean) => `(() => {
  const phone = ${JSON.stringify(phone)};
  if (phone.code) phone.code.until = Date.now() + 112000;
  const settings = ${JSON.stringify({ ...settings, phone: phoneOn })};
  const teams = ${JSON.stringify(teams)};
  const projects = ${JSON.stringify(projects)}.map((p) => ({ ...p, lastUsed: Date.now() - 3600000, sessions: 1 }));
  Object.assign(window.moonvane, {
    settings: {
      onChange(fn) { fn(settings); return () => {}; },
      onOpen() { return () => {}; },
      set: async () => {},
      effort: async () => ({ model: "Opus 5.6", level: "high", levels: ["low", "medium", "high", "xhigh"] }),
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
      devOps: {
        account: async () => ({
          state: "signed-in",
          via: "token",
          account: { id: "u-sam", name: "Sam Lind", email: "", organizations: ["contoso"] },
          sync: null,
          stops: false,
        }),
        teams: async () => ({ teams, failures: [] }),
        signOut: async () => 2,
      },
      phone: {
        onChange(fn) { fn(phone); return () => {}; },
        look: async () => {},
        offer: async () => {},
        withdraw: async () => {},
        remove: async () => {},
        openTailscale: async () => {},
      },
    },
  });
})()`;

export const settingsStub = settingsStubWith(
  { tailscale: "off", address: { state: "waiting" }, code: null, phones: [] },
  false,
);

/** Opens Settings in the built main window at `url`, on the section named, with `stubs` over its bridge. */
export async function showSettings(
  page: Page,
  url: string,
  section: string,
  stubs: readonly string[] = [settingsStub],
): Promise<void> {
  await page.addInitScript(installBridge, railData(10));
  for (const stub of stubs) await page.addInitScript(stub);
  await page.goto(new URL("index.html", url).href);
  await windowReady(page);
  // From a session, whose name the status bar then says.
  await page.keyboard.press("Meta+3");
  await page.locator('.kd-session[aria-current="true"]').waitFor();
  await page.locator(".kd-sidebar-settings").click();
  await page.getByRole("button", { name: section, exact: true }).click();
  await page.getByRole("heading", { level: 1, name: section }).waitFor();
  await page.evaluate("document.fonts.ready");
}

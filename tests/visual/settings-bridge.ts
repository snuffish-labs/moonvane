import type { Page } from "playwright-core";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { railData } from "../../src/renderer/example/rail-data.js";
import {
  antigravityServers,
  claudeAccount,
  devOpsAccount,
  effort,
  gitHubRepositories,
  gitHubState,
  plugins,
  projects,
  servers,
  settings,
  teams,
} from "../../src/renderer/example/settings-data.js";
import type { KeyMap } from "../../src/shared/key-map.js";
import type { PhoneState } from "../../src/shared/phone.js";
import { pickMore } from "./more.js";
import { windowReady } from "./window-ready.js";

/** Main's side of `window.moonvane.settings`, over the window's own: these answers, and nothing changes. */
export const settingsStubWith = (
  phone: PhoneState,
  phoneOn: boolean,
  keys: Partial<KeyMap> = {},
  claudeLogin = false,
) => `(() => {
  const phone = ${JSON.stringify(phone)};
  if (phone.code) phone.code.until = Date.now() + 112000;
  const settings = ${JSON.stringify({ ...settings, claudeLogin, phone: phoneOn, keyMap: { ...settings.keyMap, ...keys } })};
  const teams = ${JSON.stringify(teams)};
  const projects = ${JSON.stringify(projects)}.map((p) => ({ ...p, lastUsed: Date.now() - 3600000, sessions: 1 }));
  Object.assign(window.moonvane, {
    settings: {
      onChange(fn) { fn(settings); return () => {}; },
      onOpen() { return () => {}; },
      set: async () => {},
      bindKey: async () => {},
      listenForKey: async () => {},
      effort: async () => (${JSON.stringify(effort)}),
      repos: async () => [],
      pickRepoCheckout: async () => null,
      clearRepoCheckout: async () => {},
      projects: async () => projects,
      setProject: async () => projects,
      servers: { list: async () => (${JSON.stringify(servers)}) },
      antigravityServers: { list: async () => (${JSON.stringify(antigravityServers)}) },
      plugins: { list: async () => (${JSON.stringify(plugins)}) },
      claude: {
        account: async () => (${JSON.stringify(claudeAccount)}),
        setToken: async () => ({ state: "signed-out" }),
        clearToken: async () => ({ state: "signed-out" }),
        checkLogin: async () => {},
        connectors: async () => 5,
      },
      devOps: {
        account: async () => (${JSON.stringify(devOpsAccount)}),
        teams: async () => ({ teams, failures: [] }),
        signOut: async () => 2,
      },
      gitHub: {
        onChange(fn) { fn(${JSON.stringify(gitHubState())}); return () => {}; },
        repositories: async () => (${JSON.stringify(gitHubRepositories())}),
        use: async () => {},
        stop: async () => {},
        track: async () => {},
        stopTracking: async () => {},
      },
      ownServer: { onChange(fn) { fn(null); return () => {}; }, tryNow: async () => {} },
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

/** Settings with no phone, and `keys` changed. */
export const settingsStubFor = (keys: Partial<KeyMap> = {}) =>
  settingsStubWith({ tailscale: "off", address: { state: "waiting" }, code: null, phones: [] }, false, keys);
export const settingsStub = settingsStubFor();
/** Settings with Claude Code's own login picked. */
export const settingsStubOnLogin = settingsStubWith(
  { tailscale: "off", address: { state: "waiting" }, code: null, phones: [] },
  false,
  {},
  true,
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
  await pickMore(page, "Settings");
  await page.getByRole("button", { name: section, exact: true }).click();
  await page.getByRole("heading", { level: 1, name: section }).waitFor();
  await page.evaluate("document.fonts.ready");
}

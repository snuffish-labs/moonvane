import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SettingsSnapshot } from "../src/ipc.js";
import type { VimKeys } from "../src/key-map.js";
import { openLog } from "../src/log.js";
import { type LookTarget, MainSettings, type MainSettingsDeps } from "../src/main-settings.js";
import type { WorkingSpinner } from "../src/settings.js";

const dirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

function fakeLookTarget(): LookTarget & {
  zooms: number[];
  inserted: string[];
  removed: string[];
  emulated: unknown[];
} {
  let cssSeq = 0;
  let attached = false;
  const zooms: number[] = [];
  const inserted: string[] = [];
  const removed: string[] = [];
  const emulated: unknown[] = [];
  return {
    zooms,
    inserted,
    removed,
    emulated,
    setZoomFactor(factor) {
      zooms.push(factor);
    },
    async insertCSS(css) {
      inserted.push(css);
      return `css-${++cssSeq}`;
    },
    async removeInsertedCSS(key) {
      removed.push(key);
    },
    debugger: {
      isAttached: () => attached,
      attach() {
        attached = true;
      },
      async sendCommand(method, params) {
        emulated.push({ method, params });
      },
    },
  };
}

function harness(overrides: Partial<MainSettingsDeps> = {}) {
  const root = tempDir("kladler-main-settings-");
  const home = join(root, "home");
  const userData = join(home, ".config", "moonvane");
  const appData = join(home, ".config");
  const logs = join(userData, "logs");
  mkdirSync(userData, { recursive: true });
  mkdirSync(logs, { recursive: true });

  const errors: { title: string; detail: string }[] = [];
  const themeSources: string[] = [];
  const snapshots: SettingsSnapshot[] = [];
  const usageWarnings: (number | null)[] = [];
  const handoffAts: number[] = [];
  const spinners: WorkingSpinner[] = [];
  const vims: VimKeys[] = [];
  const repoCheckouts: Record<string, string>[] = [];
  const target = fakeLookTarget();
  let dark = true;
  let jumpAvailable = true;
  let loginOpen = false;
  let settingsOpen = true;

  const onSettingsChanged = vi.fn();
  const onQueueSettingsChanged = vi.fn();
  const onReadSettingsChanged = vi.fn();
  const unregisterJump = vi.fn();
  const applyStatusRing = vi.fn();
  const openPath = vi.fn(async () => "");

  const store = new MainSettings({
    settingsFile: join(userData, "settings.json"),
    keysFile: join(userData, "keys.json"),
    home,
    appData,
    platform: "darwin",
    isPackaged: true,
    linuxExecPath: "/usr/bin/moonvane",
    log: openLog(logs, "main", 100_000),
    onError: (title, detail) => errors.push({ title, detail }),
    setThemeSource: (source) => themeSources.push(source),
    isDark: () => dark,
    holdJump: () => jumpAvailable,
    unregisterJump,
    applyStatusRing,
    windows: () => [target],
    sendSettingsChanged: (s) => snapshots.push(s),
    hasSettingsWindow: () => settingsOpen,
    notifyMain: {
      usageWarning: (p) => usageWarnings.push(p),
      handoffAt: (p) => handoffAts.push(p),
      workingSpinner: (s) => spinners.push(s),
      vimKeys: (v) => vims.push(v),
      repoCheckouts: (c) => repoCheckouts.push(c),
    },
    onSettingsChanged,
    onQueueSettingsChanged,
    onReadSettingsChanged,
    syncedPulls: () => [],
    loginItem: {
      get: () => loginOpen,
      set: (open) => {
        loginOpen = open;
      },
    },
    openPath,
    listHistory: async () => [],
    ...overrides,
  });

  return {
    root,
    home,
    userData,
    store,
    target,
    errors,
    themeSources,
    snapshots,
    usageWarnings,
    handoffAts,
    spinners,
    vims,
    repoCheckouts,
    onSettingsChanged,
    onQueueSettingsChanged,
    onReadSettingsChanged,
    unregisterJump,
    applyStatusRing,
    openPath,
    setDark: (v: boolean) => {
      dark = v;
    },
    setJumpAvailable: (v: boolean) => {
      jumpAvailable = v;
    },
    setSettingsOpen: (v: boolean) => {
      settingsOpen = v;
    },
  };
}

describe("MainSettings", () => {
  it("loads saved settings, reports corrupt settings.json via onError, and keeps defaults", async () => {
    const h = harness();
    writeFileSync(join(h.userData, "settings.json"), "{not valid json");
    await h.store.loadSettings();

    expect(h.store.current.theme).toBe("system");
    expect(h.themeSources).toEqual(["system"]);
    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.title).toBe("MoonVane could not read its settings");
    expect(h.errors[0]?.detail).toMatch(/Error id [0-9a-f]{6}/);

    writeFileSync(join(h.userData, "settings.json"), JSON.stringify({ theme: "latte", textSize: "large" }));
    await h.store.loadSettings();
    expect(h.store.current.theme).toBe("latte");
    expect(h.store.current.textSize).toBe("large");
    expect(h.themeSources).toEqual(["system", "light"]);
  });

  it("persists changes, notifies windows and subsystems, and refuses systemJump when another app holds it", async () => {
    const h = harness();
    await h.store.set("theme", "mocha");
    await h.store.set("textSize", "large");
    await h.store.set("workingSpinner", "arc");
    await h.store.set("usageWarning", "90");
    await h.store.set("handoffAt", "70");
    await h.store.set("queueOrder", "oldest");
    await h.store.set("readCode", "off");
    await h.store.set("statusRing", "off");
    await h.store.set("systemJump", "off");

    expect(h.store.current.theme).toBe("mocha");
    expect(h.target.zooms).toEqual([1.15]);
    expect(h.spinners).toEqual(["arc"]);
    expect(h.usageWarnings).toEqual([90]);
    expect(h.handoffAts).toEqual([70]);
    expect(h.onQueueSettingsChanged).toHaveBeenCalledTimes(1);
    expect(h.onReadSettingsChanged).toHaveBeenCalledTimes(1);
    expect(h.applyStatusRing).toHaveBeenCalledTimes(1);
    expect(h.unregisterJump).toHaveBeenCalledTimes(1);
    expect(h.snapshots.length).toBeGreaterThan(0);

    // Turning systemJump back on fails unsaved when another app holds it.
    h.setJumpAvailable(false);
    await expect(h.store.set("systemJump", "on")).rejects.toThrow(/Another app holds this key/);
    expect(h.store.current.systemJump).toBe(false);

    // Persisted file matches current state.
    const saved = JSON.parse(readFileSync(join(h.userData, "settings.json"), "utf8")) as Record<string, unknown>;
    expect(saved.theme).toBe("mocha");
    expect(saved.systemJump).toBe(false);
  });

  it("toggles theme, archives past sessions, and remembers trusted folders", async () => {
    const h = harness();
    h.setDark(true);
    await h.store.toggleTheme();
    expect(h.store.current.theme).toBe("latte");

    const id = "11111111-1111-4111-8111-111111111111";
    const archived = await h.store.archivePastSession(id, true);
    expect(archived).toEqual([id]);

    h.store.rememberTrust("/tmp/repo", "fp-123");
    await h.store.flushed();
    expect(h.store.current.trustedFolders["/tmp/repo"]).toBe("fp-123");
  });

  it("protects a broken keys.json from rebind overwrites until resetKeys restores defaults", async () => {
    const h = harness();
    writeFileSync(join(h.userData, "keys.json"), JSON.stringify({ leader: "j" }));
    await h.store.loadKeyMap();

    expect(h.errors).toHaveLength(1);
    expect(h.errors[0]?.title).toBe("MoonVane could not use your key map");
    await expect(h.store.set("leaderKey", ",")).rejects.toThrow(/Fix keys\.json or reset it first/);

    await h.store.set("resetKeys", null);
    expect(h.store.vimKeys().keys).toEqual({ leader: "Space", hints: "f", command: ":" });

    await h.store.set("leaderKey", ",");
    expect(h.store.vimKeys().keys.leader).toBe(",");
    expect(h.vims.at(-1)?.keys.leader).toBe(",");
  });

  it("creates keys.json on first openKeyMap and throws if the system editor reports an error", async () => {
    const h = harness();
    const keysPath = join(h.userData, "keys.json");
    expect(existsSync(keysPath)).toBe(false);

    await h.store.openKeyMap();
    expect(existsSync(keysPath)).toBe(true);
    expect(h.openPath).toHaveBeenCalledWith(keysPath);

    h.openPath.mockResolvedValueOnce("no editor");
    await expect(h.store.openKeyMap()).rejects.toThrow(/Couldn't open/);
  });

  it("applies zoom, chained look CSS, and reduced motion on window load and setting changes", async () => {
    const h = harness();
    await h.store.set("accent", "blue");
    await h.store.set("reduceMotion", "on");

    expect(h.target.inserted.length).toBeGreaterThan(0);
    expect(h.target.emulated).toContainEqual({
      method: "Emulation.setEmulatedMedia",
      params: { features: [{ name: "prefers-reduced-motion", value: "reduce" }] },
    });

    // Reloading a window drops inserted styles, so onWindowLoaded re-applies zoom and CSS cleanly.
    h.store.onWindowLoaded(h.target);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.target.zooms.at(-1)).toBe(1);
    expect(h.target.inserted.length).toBeGreaterThanOrEqual(2);
  });

  it("tracks pendingFind, formats tilde paths in snapshot, and validates project overrides", async () => {
    const projectDir = tempDir("kladler-project-");
    const h = harness({
      listHistory: async () => [
        { sessionId: "s1", cwd: projectDir, lastModified: 1000, firstPrompt: "hi", title: "Session", gitBranch: null },
      ],
    });

    h.store.setPendingFind("Keyboard");
    expect(h.store.takePendingFind()).toBe("Keyboard");
    expect(h.store.takePendingFind()).toBeNull();
    h.store.setPendingFind("Vim");
    h.store.clearPendingFind();
    expect(h.store.takePendingFind()).toBeNull();

    const snap = await h.store.snapshot();
    expect(snap.file).toBe("~/.config/moonvane/settings.json");
    expect(snap.keysFile).toBe("~/.config/moonvane/keys.json");

    const updated = await h.store.setProject({ path: projectDir, key: "model", value: "sonnet" });
    expect(updated).toHaveLength(1);
    expect(updated[0]?.overrides).toEqual({
      model: { file: "settings.local.json", value: "sonnet" },
      defaultMode: null,
    });

    await expect(h.store.setProject({ path: "/not/a/project", key: "model", value: "sonnet" })).rejects.toThrow(
      /not one of your projects/,
    );
    await expect(h.store.setProject({ path: projectDir, key: "theme", value: "mocha" })).rejects.toThrow(
      /sets only its model and mode/,
    );
  });

  it("persists repoCheckouts, enforces containment in repoFileLink, and notifies main on set and clear", async () => {
    const checkout = tempDir("kladler-checkout-");
    writeFileSync(join(checkout, "app.ts"), "export const x = 1;\n");
    const pull = {
      organization: "contoso",
      project: "Shop",
      repository: "web-shop",
      projectId: "p-shop",
      repositoryId: "r-web-shop",
      id: 1,
      title: "Fix",
      author: { id: "a", name: "Anna" },
      created: "2026-12-16T10:00:00Z",
      draft: false,
      source: "feat/x",
      target: "main",
      head: "abc",
      reviewers: [],
      stats: { files: 1, added: 1, removed: 0 },
      checks: { build: "passed" as const, policies: { passed: 0, required: 0 }, list: [] },
      url: "https://dev.azure.com/contoso/Shop/_git/web-shop/pullrequest/1",
      me: "me",
      askedAs: "me" as const,
      group: "waiting" as const,
      firstRead: null,
      toWorkThrough: null,
    };
    const h = harness({ syncedPulls: () => [pull] });

    // Unconfigured repo and unknown repo keys are rejected.
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "app.ts", 1)).toThrow(/No local checkout is set/);
    expect(() => h.store.repoFileLink("toString", "app.ts", 1)).toThrow(/No local checkout is set/);
    expect(() => h.store.checkRepoKey("contoso/unknown")).toThrow(/not a repository in the pull request inbox/);
    await expect(h.store.setRepoCheckout("contoso/r-web-shop", "relative/path")).rejects.toThrow(
      /absolute folder path/,
    );

    await h.store.setRepoCheckout("contoso/r-web-shop", checkout);
    expect(h.store.current.repoCheckouts).toEqual({ "contoso/r-web-shop": checkout });
    expect(h.repoCheckouts).toEqual([{ "contoso/r-web-shop": checkout }]);
    expect(JSON.parse(readFileSync(join(h.userData, "settings.json"), "utf8")).repoCheckouts).toEqual({
      "contoso/r-web-shop": checkout,
    });

    // In-checkout paths build an Antigravity link; escapes and malformed args are refused.
    expect(h.store.repoFileLink("contoso/r-web-shop", "app.ts", 12)).toBe(
      `antigravity-ide://file${join(checkout, "app.ts")}:12`,
    );
    expect(h.store.repoFileLink("contoso/r-web-shop", "app.ts", null)).toBe(
      `antigravity-ide://file${join(checkout, "app.ts")}`,
    );
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "../etc/passwd", 1)).toThrow(/isn't a file in/);
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "/etc/passwd", 1)).toThrow(/isn't a file in/);
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "app.ts", 1.5)).toThrow(/can't read/);

    await h.store.set("clearRepoCheckout", "contoso/r-web-shop");
    expect(h.store.current.repoCheckouts).toEqual({});
    expect(h.repoCheckouts.at(-1)).toEqual({});
    expect(() => h.store.repoFileLink("contoso/r-web-shop", "app.ts", 1)).toThrow(/No local checkout is set/);
  });
});

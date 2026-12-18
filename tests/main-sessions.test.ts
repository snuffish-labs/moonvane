import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StoredSession } from "@kladler/core/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLog } from "../src/log.js";
import {
  foldersOf,
  idOf,
  parseDoneArg,
  parseHistoryArchiveArg,
  parseHistorySearchArg,
  parseRenameArg,
  parseResizeArg,
  parseReviewOpenArg,
  parseReviewScope,
  parseSettingsFind,
  serveSessions,
  type VcHistoryModule,
} from "../src/main-sessions.js";
import { FIND_MAX } from "../src/main-settings.js";
import type { Sessions } from "../src/sessions.js";
import { KnownFolders } from "../src/shell.js";

type FakePort = { id: string; closed: boolean; close(): void };
type FakeEvent = {
  role: "page" | "panel" | "other";
  senderFrame: { url: string } | null;
  sender: {
    messages: { channel: string; message: unknown; transfer?: FakePort[] }[];
    postMessage(channel: string, message: unknown, transfer?: FakePort[]): void;
  };
};

const dirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() ?? "", { recursive: true, force: true });
});

function makeEvent(role: FakeEvent["role"], url = "app://kladler/"): FakeEvent {
  const messages: FakeEvent["sender"]["messages"] = [];
  return {
    role,
    senderFrame: { url },
    sender: {
      messages,
      postMessage(channel, message, transfer) {
        messages.push({ channel, message, ...(transfer ? { transfer } : {}) });
      },
    },
  };
}

function createHarness(
  overrides: {
    first?: string | null;
    now?: () => number;
    history?: StoredSession[];
    vcHistory?: VcHistoryModule;
    readDefaultModel?: () => Promise<string | null>;
    pickedFolder?: string | null;
  } = {},
) {
  const root = tempDir("kladler-main-sessions-");
  const home = join(root, "home");
  const repoA = join(root, "repo-a");
  const repoB = join(root, "repo-b");
  const logs = join(root, "logs");
  mkdirSync(home, { recursive: true });
  mkdirSync(repoA, { recursive: true });
  mkdirSync(repoB, { recursive: true });
  mkdirSync(logs, { recursive: true });

  const onHandlers = new Map<string, (e: FakeEvent, ...args: unknown[]) => void>();
  const rawHandlers = new Map<string, (e: FakeEvent, ...args: unknown[]) => unknown>();
  const pageHandlers = new Map<string, (...args: unknown[]) => unknown>();
  const createdPorts: { port1: FakePort; port2: FakePort }[] = [];
  const callOrder: string[] = [];

  const sessionList = [
    {
      id: "1",
      cwd: repoA,
      state: "running" as const,
      title: null,
      task: null,
      done: false,
      exitCode: null,
      error: null,
    },
  ];
  const sessions = {
    list: vi.fn(() => sessionList),
    connectTab: vi.fn((id: string) => id === "1"),
    start: vi.fn(async () => "2"),
    stop: vi.fn(async () => {}),
    restart: vi.fn(async () => {}),
    rename: vi.fn(),
    markDone: vi.fn(),
    archive: vi.fn(async (id: string) => {
      callOrder.push(`archive:${id}`);
    }),
    reopen: vi.fn(async () => "3"),
    continueFrom: vi.fn(async () => "4"),
  };
  const workspaceStore = {
    list: vi.fn(() => []),
    move: vi.fn(),
    activate: vi.fn(),
    resize: vi.fn(),
    even: vi.fn(),
  };
  const knownFolders = new KnownFolders(() => [repoA]);
  const reviews = {
    diff: vi.fn(async () => []),
    reviewed: vi.fn(async () => {}),
    lines: vi.fn(async () => ["a"]),
    revert: vi.fn(async () => {}),
    editorLink: vi.fn(() => "antigravity://file/repo-a/a.ts:10"),
  };
  const plans = {
    run: vi.fn(async () => null),
    view: vi.fn(() => null),
    phaseChecks: vi.fn(() => null),
    stop: vi.fn(async () => {}),
    writeHandoff: vi.fn(async () => ({ file: "h.md" }) as never),
    saveHandoff: vi.fn(async () => ({ file: "h.md" }) as never),
    startHandoff: vi.fn(async () => ({ id: "5", message: "go" })),
    readHandoff: vi.fn(async () => ({ file: "h.md" }) as never),
    askPhase: vi.fn(async () => "answer"),
    past: vi.fn(async () => []),
  };
  const flushNeedsYou = vi.fn(async (id: string) => {
    callOrder.push(`flush:${id}`);
  });
  const openSettings = vi.fn();
  const openExternal = vi.fn(async () => {});
  const settings = {
    openAt: vi.fn(() => "home" as const),
    notifications: vi.fn(() => true),
    dockBadge: vi.fn(() => true),
    archivedSessions: vi.fn(() => ["11111111-1111-1111-1111-111111111111"]),
    toggleTheme: vi.fn(async () => {}),
    defaultMode: vi.fn(async () => "default"),
    archivePastSession: vi.fn(async (id: string, archived: boolean) => (archived ? [id] : [])),
  };
  const historyList: StoredSession[] = overrides.history ?? [
    {
      sessionId: "11111111-1111-1111-1111-111111111111",
      cwd: repoB,
      title: "Past work",
      lastModified: 1000,
      gitBranch: "main",
    },
  ];
  const vcHistory: VcHistoryModule = overrides.vcHistory ?? {
    screensBySession: () => ({ "11111111-1111-1111-1111-111111111111": 2 }),
    decisionsBySession: async () => ({ "11111111-1111-1111-1111-111111111111": 1 }),
    pastDecisions: async () => [
      {
        session: "11111111-1111-1111-1111-111111111111",
        id: "0001",
        topic: "arch",
        date: "2026-12-01",
        status: "active",
      },
    ],
    pastScreens: () => [{ session: "11111111-1111-1111-1111-111111111111", file: "home.html", at: 500 }],
  };
  const readDefaultModel = vi.fn(overrides.readDefaultModel ?? (async () => "Opus · high"));
  const searchHistory = vi.fn(async () => []);
  const historyPreview = vi.fn(async () => ({ first: "hi", recent: [] }));

  let portSeq = 0;
  serveSessions<FakePort, FakeEvent, FakeEvent>({
    ipcMain: {
      on(channel, listener) {
        onHandlers.set(channel, listener);
      },
      handle(channel, listener) {
        rawHandlers.set(channel, listener);
      },
    },
    handle(channel, fn) {
      pageHandlers.set(channel, fn);
    },
    fromPage: (e) => e.role === "page",
    fromPanel: (e) => e.role === "panel",
    makeChannel() {
      const id = String(++portSeq);
      const pair = {
        port1: {
          id: `${id}-a`,
          closed: false,
          close() {
            this.closed = true;
          },
        },
        port2: {
          id: `${id}-b`,
          closed: false,
          close() {
            this.closed = true;
          },
        },
      };
      createdPorts.push(pair);
      return pair;
    },
    sessions: sessions as unknown as Sessions,
    first: overrides.first === undefined ? "1" : overrides.first,
    workspaceStore,
    knownFolders,
    reviews,
    plans,
    flushNeedsYou,
    pickFolder: async () => (overrides.pickedFolder === undefined ? repoB : overrides.pickedFolder),
    openSettings,
    openExternal,
    settings,
    vcFolder: () => root,
    home,
    homedir: home,
    env: {},
    platform: "linux",
    packaged: false,
    notificationsSupported: () => true,
    log: openLog(logs, "main", 100_000),
    ...(overrides.now ? { now: overrides.now } : {}),
    loadToken: () => "",
    listHistory: async () => historyList,
    searchHistory,
    historyPreview,
    vcHistoryModule: async () => vcHistory,
    readDefaultModel,
  });

  const invoke = (channel: string, ...args: unknown[]) => {
    const fn = pageHandlers.get(channel);
    if (!fn) throw new Error(`No page handler for ${channel}`);
    return fn(...args);
  };
  const invokeRaw = (channel: string, e: FakeEvent, ...args: unknown[]) => {
    const fn = rawHandlers.get(channel);
    if (!fn) throw new Error(`No raw handler for ${channel}`);
    return fn(e, ...args);
  };
  const emit = (channel: string, e: FakeEvent, ...args: unknown[]) => {
    const fn = onHandlers.get(channel);
    if (!fn) throw new Error(`No on handler for ${channel}`);
    fn(e, ...args);
  };

  return {
    home,
    repoA,
    repoB,
    sessions,
    workspaceStore,
    knownFolders,
    reviews,
    plans,
    flushNeedsYou,
    openSettings,
    openExternal,
    settings,
    readDefaultModel,
    searchHistory,
    historyPreview,
    createdPorts,
    callOrder,
    invoke,
    invokeRaw,
    emit,
  };
}

describe("main-sessions pure validation helpers", () => {
  it("validates session ids, rename/done/resize payloads, settings search, history args, and review args", () => {
    expect(idOf("1")).toBe("1");
    expect(() => idOf(123)).toThrow(/session id/);

    expect(parseRenameArg({ id: "1", title: "Fix" })).toEqual({ id: "1", title: "Fix" });
    expect(() => parseRenameArg({ id: "1", title: 42 })).toThrow(/name must be a string/);
    expect(() => parseRenameArg(null)).toThrow(/name must be a string/);

    expect(parseDoneArg({ id: "1", done: true })).toEqual({ id: "1", done: true });
    expect(() => parseDoneArg({ id: "1", done: "yes" })).toThrow(/whether the session is done/);

    expect(parseResizeArg({ split: "s1", ratio: 0.4 })).toEqual({ split: "s1", ratio: 0.4 });
    expect(() => parseResizeArg({ split: "s1", ratio: "0.4" })).toThrow(/split and place/);

    expect(parseSettingsFind(undefined)).toBeUndefined();
    expect(parseSettingsFind("Vim")).toBe("Vim");
    expect(() => parseSettingsFind("x".repeat(FIND_MAX + 1))).toThrow(/short string/);
    expect(() => parseSettingsFind(42)).toThrow(/short string/);

    expect(parseHistorySearchArg({ query: "fix", ids: ["a", "b"] })).toEqual({ query: "fix", ids: ["a", "b"] });
    expect(() => parseHistorySearchArg({ query: "fix", ids: [1] })).toThrow(/history search/);

    const validUuid = "11111111-1111-1111-1111-111111111111";
    expect(parseHistoryArchiveArg({ id: validUuid, archived: true })).toEqual({ id: validUuid, archived: true });
    expect(() => parseHistoryArchiveArg({ id: "../etc", archived: true })).toThrow(/Archiving takes/);
    expect(() => parseHistoryArchiveArg({ id: validUuid, archived: "no" })).toThrow(/Archiving takes/);

    expect(parseReviewScope("session")).toBe("session");
    expect(() => parseReviewScope("everything")).toThrow(/review request/);

    expect(parseReviewOpenArg("1", "src/a.ts", 12)).toEqual({ sessionId: "1", path: "src/a.ts", line: 12 });
    expect(parseReviewOpenArg("1", "src/a.ts", null)).toEqual({ sessionId: "1", path: "src/a.ts", line: null });
    expect(() => parseReviewOpenArg("1", "src/a.ts", 1.5)).toThrow(/open-in-editor/);
    expect(() => parseReviewOpenArg(1, "src/a.ts", null)).toThrow(/open-in-editor/);

    const existing = foldersOf(
      [
        { sessionId: "a", cwd: "/exists", title: "", lastModified: 1, gitBranch: null },
        { sessionId: "b", cwd: "/gone", title: "", lastModified: 1, gitBranch: null },
      ],
      (p) => p === "/exists",
    );
    expect(existing).toEqual(["/exists"]);
  });
});

describe("serveSessions IPC handlers", () => {
  it("transfers a MessageChannel port for known sessions from the page and closes both ends on refusal", () => {
    const h = createHarness({ first: "1" });

    // Default (undefined id) connects to `first` from the main page.
    const pageEvent = makeEvent("page");
    h.emit("session:connect", pageEvent, undefined);
    expect(pageEvent.sender.messages).toHaveLength(1);
    expect(pageEvent.sender.messages[0]?.channel).toBe("session:port");
    expect(pageEvent.sender.messages[0]?.message).toEqual({ sessionId: "1" });
    expect(pageEvent.sender.messages[0]?.transfer).toHaveLength(1);
    expect(h.createdPorts[0]?.port1.closed).toBe(false);

    // Non-page frame is refused without creating a channel.
    const otherEvent = makeEvent("other", "http://127.0.0.1:9999/");
    h.emit("session:connect", otherEvent, "1");
    expect(otherEvent.sender.messages).toEqual([{ channel: "session:port", message: { sessionId: "1" } }]);
    expect(h.createdPorts).toHaveLength(1);

    // Unknown session id closes both ports and replies with no port transfer.
    const missEvent = makeEvent("page");
    h.emit("session:connect", missEvent, "unknown");
    expect(h.createdPorts[1]?.port1.closed).toBe(true);
    expect(h.createdPorts[1]?.port2.closed).toBe(true);
    expect(missEvent.sender.messages).toEqual([{ channel: "session:port", message: { sessionId: "unknown" } }]);
  });

  it("allows sessions:list from page and panel only, and flushes Needs you before archiving a session", async () => {
    const h = createHarness();
    expect(h.invokeRaw("sessions:list", makeEvent("page"))).toHaveLength(1);
    expect(h.invokeRaw("sessions:list", makeEvent("panel"))).toHaveLength(1);
    expect(() => h.invokeRaw("sessions:list", makeEvent("other"))).toThrow(/only for Klådler's page/);

    await h.invoke("session:archive", "1");
    expect(h.callOrder).toEqual(["flush:1", "archive:1"]);
  });

  it("enforces KnownFolders on session:start and hands picked/dropped/recent/history folders safely", async () => {
    const h = createHarness();
    // Arbitrary unknown folder is rejected before sessions.start runs.
    expect(() => h.invoke("session:start", { cwd: h.repoB, mode: null, model: null })).toThrow();
    expect(h.sessions.start).not.toHaveBeenCalled();

    // Non-page frame dropping a folder is ignored.
    h.emit("folders:dropped", makeEvent("other"), h.repoB);
    expect(() => h.invoke("session:start", { cwd: h.repoB, mode: null, model: null })).toThrow();

    // Picking a folder hands it to KnownFolders, enabling session:start.
    expect(await h.invoke("folders:pick")).toBe(h.repoB);
    expect(await h.invoke("session:start", { cwd: h.repoB, mode: "plan", model: "sonnet" })).toBe("2");
    expect(h.sessions.start).toHaveBeenCalledWith(h.repoB, "plan", null, null, "sonnet");
  });

  it("caches claude:default-model for 60s and falls back to null on errors", async () => {
    let clock = 1_000;
    let calls = 0;
    const h = createHarness({
      now: () => clock,
      readDefaultModel: async () => {
        calls++;
        if (calls === 2) throw new Error("claude missing");
        return `Model-${calls}`;
      },
    });

    expect(await h.invoke("claude:default-model")).toBe("Model-1");
    clock += 30_000;
    expect(await h.invoke("claude:default-model")).toBe("Model-1");
    expect(h.readDefaultModel).toHaveBeenCalledTimes(1);

    clock += 31_000;
    expect(await h.invoke("claude:default-model")).toBeNull();
    expect(h.readDefaultModel).toHaveBeenCalledTimes(2);
  });

  it("routes history, review, workspaces, and plan/handoff IPC handlers with edge validation", async () => {
    const h = createHarness();
    const uuid = "11111111-1111-1111-1111-111111111111";

    const past = (await h.invoke("history:list")) as { sessionId: string; screens: number; decisions: number }[];
    expect(past).toHaveLength(1);
    expect(past[0]?.screens).toBe(2);
    expect(past[0]?.decisions).toBe(1);
    expect(await h.invoke("history:decisions")).toEqual([
      { sessionId: uuid, id: "0001", topic: "arch", date: "2026-12-01", status: "active" },
    ]);
    expect(await h.invoke("history:screens")).toEqual([{ sessionId: uuid, file: "home.html", at: 500 }]);
    expect(await h.invoke("history:reopen", uuid)).toBe("3");
    expect(await h.invoke("history:continue", uuid)).toBe("4");
    await expect(h.invoke("history:reopen", "not-a-uuid")).rejects.toThrow(/Not a Claude Code session id/);

    await h.invoke("review:diff", "1", "branch");
    expect(h.reviews.diff).toHaveBeenCalledWith("1", "branch");
    expect(() => h.invoke("review:diff", "1", "bogus")).toThrow(/review request/);
    await h.invoke("review:open", "1", "a.ts", 10);
    expect(h.openExternal).toHaveBeenCalledWith("antigravity://file/repo-a/a.ts:10");

    h.invoke("workspace:activate", "1");
    expect(h.workspaceStore.activate).toHaveBeenCalledWith("1");
    expect(() => h.invoke("workspace:even", 42)).toThrow(/Even sizes takes a workspace/);

    await h.invoke("plan:stop", "1");
    expect(h.plans.stop).toHaveBeenCalledWith("1");
    expect(await h.invoke("handoff:ask", uuid, "why?")).toBe("answer");
    expect(h.plans.askPhase).toHaveBeenCalledWith(uuid, "why?");
  });
});

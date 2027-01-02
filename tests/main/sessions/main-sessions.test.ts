import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { trustFingerprint } from "@moonvane/core/folder-settings";
import type { Noted, StoredSession } from "@moonvane/core/protocol";
import { readSurfaceKit } from "@moonvane/core/surface-kit";
import type { UIMessage } from "@tanstack/ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLog } from "../../../src/main/app/log.js";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { type CloudRow, CloudSessions } from "../../../src/main/cloud/cloud-sessions.js";
import type { WorktreeEnd } from "../../../src/main/coordinator/worktrees.js";
import {
  foldersOf,
  idOf,
  parseDoneArg,
  parseHistoryArchiveArg,
  parseHistorySearchArg,
  parseRenameArg,
  parseResizeArg,
  parseReviewOpenArg,
  serveSessions,
} from "../../../src/main/sessions/main-sessions.js";
import { parseReviewScope, Reviews } from "../../../src/main/sessions/review.js";
import type { SessionInfo, SessionItem, Sessions } from "../../../src/main/sessions/sessions.js";
import { type HeldTrust, listShelves } from "../../../src/main/templates/templates.js";
import type { AtWork } from "../../../src/shared/decided.js";
import type { Schedule } from "../../../src/shared/schedule.js";
import type { TemplateDraft } from "../../../src/shared/templates.js";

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
  // The real path, as git gives it: macOS's temp folder is a link.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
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
    now?: () => number;
    /** Sessions Claude Code kept that History's list no longer reaches. */
    kept?: StoredSession[];
    history?: StoredSession[];
    readDefaultModel?: (cwd?: string) => Promise<string | null>;
    pickedFolder?: string | null;
    reviews?: Reviews;
    historyMessages?: () => Promise<UIMessage[]>;
    readChecklist?: () => Noted[];
    callOutput?: () => Promise<string | null>;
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
  const server = {
    list: vi.fn((): SessionInfo[] => []),
    connectTab: vi.fn((id: string) => id === "server-1"),
    stop: vi.fn((id: string) => id === "server-1"),
    keyOf: vi.fn((id: string) => (id === "server-1" ? "server north 1" : undefined)),
    mayHave: vi.fn((key: string) => key === "server north 1"),
    looksFor: vi.fn(),
    startIn: vi.fn(async () => "server-s1"),
    commentsSent: vi.fn(),
    settleComment: vi.fn(),
    reviews: {
      ...{ diff: vi.fn(async () => []), changed: vi.fn(async () => []), newer: vi.fn(async () => 2) },
      ...{ reviewed: vi.fn(), blobs: vi.fn(async () => []), lines: vi.fn(async () => []), image: vi.fn() },
      ...{ revert: vi.fn(), edit: vi.fn() },
    },
  };
  const sessions = {
    list: vi.fn((): { cwd: string; [field: string]: unknown }[] => sessionList),
    connectTab: vi.fn((id: string) => id === "1"),
    start: vi.fn(async () => "2"),
    startWith: vi.fn(async () => "2"),
    startScheduled: vi.fn(() => ({ id: "2", ready: Promise.resolve() })),
    runGoes: vi.fn((_id: string): "works" | "waits" | null => null),
    say: vi.fn((_id: string, _text: string, _by: object) => true),
    worksIn: vi.fn((_cwd: string) => false),
    stop: vi.fn(async () => {}),
    restart: vi.fn(async () => {}),
    saysFirst: vi.fn(() => false),
    commentsSent: vi.fn(),
    tickFinding: vi.fn(),
    reviewOver: vi.fn(),
    settleComment: vi.fn(),
    rename: vi.fn(),
    markDone: vi.fn(),
    seePush: vi.fn(),
    archive: vi.fn(async (id: string) => {
      callOrder.push(`archive:${id}`);
    }),
    reopen: vi.fn(async () => "3"),
    continueFrom: vi.fn(async () => "4"),
    making: vi.fn(async (_draft: string): Promise<string | null> => null),
    startMaking: vi.fn(async () => "5"),
    draftGone: vi.fn(),
    draftEdited: vi.fn(),
    setFolders: vi.fn(),
    open: vi.fn(() => [{ resume: OPEN }]),
    checkoutOf: vi.fn(() => "/work/web"),
    claudeSession: vi.fn((_id: string): string | null => OPEN),
    storedSession: vi.fn((_id: string): string | null => OPEN),
  };
  const coordinators = {
    ...{ of: vi.fn((): SessionInfo | null => null), start: vi.fn(async () => "7"), takeBack: vi.fn() },
    atWork: vi.fn(async (): Promise<AtWork | null> => null),
    addFolder: vi.fn(),
    ...{ rules: vi.fn(() => ({ words: [], standing: [] })), addRule: vi.fn(), removeRule: vi.fn() },
    ...{
      notes: vi.fn(() => [{ folder: "/work/web", subjects: [], unread: [] }]),
      addNote: vi.fn(),
      editNote: vi.fn(() => "n2"),
      removeNote: vi.fn(),
    },
  };
  const limits = {
    now: () => ({ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null, window: null }),
    raise: vi.fn(),
  };
  const landings = {
    of: vi.fn(async () => [
      { folder: "/work/web", onto: "main", to: "/srv/shop-web.git", host: null, pulls: false, yours: false, rows: [] },
    ]),
    move: vi.fn(async () => undefined),
    push: vi.fn(async () => undefined),
    leaveOut: vi.fn(async () => undefined),
    commit: vi.fn(async () => undefined),
  };
  const decided = { "0c0": [{ id: "d1", at: 1, session: "9f2c41d7", summary: "Told it.", word: "it is fine" }] };
  const earlyStarts = { begin: vi.fn(), end: vi.fn(async () => undefined) };
  const worktrees = {
    remove: vi.fn(async (cwd: string, open: () => readonly string[]): Promise<WorktreeEnd | null> => {
      callOrder.push(`remove:${cwd}:${open().length}`);
      return { branch: "lanes/4211" };
    }),
    bringBack: vi.fn(async (_cwd: string) => false),
    checkoutBranch: vi.fn(async (cwd: string, branch: string) => ({ folder: cwd, branch })),
    isGone: vi.fn((_cwd: string) => false),
    keptFor: vi.fn(async () => ({ [PAST]: "2 files not committed" })),
    makeAgain: vi.fn(async (_cwd: string, _made: object) => undefined),
    takeBack: vi.fn(async (_cwd: string) => undefined),
    removedOf: vi.fn(async (_cwd: string): Promise<string | null> => null),
    makeFor: vi.fn(
      async (folder: string, _words: string, _promised: () => readonly string[], _base?: "head" | "default") => folder,
    ),
    apart: vi.fn(async (_folder: string, _branch: string): Promise<{ mine: number; theirs: number } | null> => null),
    makeOn: vi.fn(
      async (folder: string, branch: string, _how?: { sha?: string; asItIs?: boolean; still?: () => void }) =>
        `/profile/worktrees/${branch.replaceAll("/", "-")}${folder}`,
    ),
    startedIn: vi.fn(async (list: readonly StoredSession[]) => [...list]),
    offer: vi.fn(
      async (
        _folder: string,
      ): Promise<{ brings: string[]; misses: string[]; defaultBranch?: string } | { cant: string }> => ({
        brings: [],
        misses: [],
      }),
    ),
    isOne: vi.fn((_folder: string) => false),
  };
  const workspaceStore = {
    list: vi.fn(() => []),
    move: vi.fn(),
    activate: vi.fn(),
    resize: vi.fn(),
    even: vi.fn(),
    order: vi.fn(),
    pin: vi.fn(),
    groups: vi.fn(() => []),
    makeGroup: vi.fn(),
    renameGroup: vi.fn(),
    removeGroup: vi.fn(),
    orderGroups: vi.fn(),
    putInGroup: vi.fn(),
  };
  let cloudIds = 0;
  const pickFolder = vi.fn(
    async (_title: string): Promise<string | null> =>
      overrides.pickedFolder === undefined ? repoB : overrides.pickedFolder,
  );
  const cloudSessions = new CloudSessions({
    file: join(root, "cloud-sessions.json"),
    newId: () => `cloud-${++cloudIds}`,
    now: () => 1_000,
    onChange: () => undefined,
  });
  const cloudWatch = { look: vi.fn(async () => undefined) };
  const originBranches = vi.fn(
    async (): Promise<{ start: string | null; claude: string[] }> => ({ start: null, claude: [] }),
  );
  const cloudPulls = {
    draft: vi.fn(async () => ({ title: "Export the list", description: "It exports." })),
    open: vi.fn(async () => ({
      pull: { number: 482, url: "https://dev.azure.com/x/y/_git/z/pullrequest/482", draft: true, said: null },
      already: false,
    })),
  };
  const knownFolders = new KnownFolders(() => [{ cwd: repoA }]);
  const trustedFolders: Record<string, string> = {};
  const templates = {
    library: join(root, "library"),
    changed: vi.fn(),
    trusted: () => trustedFolders,
    keepTrust: async (held: HeldTrust[]) => {
      for (const { key, now } of held) trustedFolders[key] = now;
    },
    drafts: {
      dir: join(root, "template-drafts"),
      // Electron's trash is the one thing here that isn't the real one: a name beside the profile stands in for it.
      trash: vi.fn(async (path: string) => renameSync(path, join(root, `trashed-${basename(path)}`))),
      changed: vi.fn(),
    },
    dirOf: () => join(root, "library"),
  };
  const reviews = {
    trees: vi.fn(async () => ({ from: "tree1", to: "tree2", at: 1_000 })),
    diff: vi.fn(async () => []),
    changed: vi.fn(async () => []),
    newer: vi.fn(async () => 0),
    reviewed: vi.fn(async () => {}),
    blobs: vi.fn(async () => ["abc", null]),
    lines: vi.fn(async () => ["a"]),
    image: vi.fn(async () => "iVBO"),
    revert: vi.fn(async () => {}),
    edit: vi.fn(async () => {}),
    sinceMessage: vi.fn(async () => null),
    putBack: vi.fn(async () => {}),
    editorLink: vi.fn(() => "antigravity://file/repo-a/a.ts:10"),
    changeLink: vi.fn(
      async (_id: string, path: string, line: number | null) => `antigravity://file/top/${path}:${line}`,
    ),
  };
  const skillReviews = { in: vi.fn(() => []), startOn: vi.fn(() => "4") };
  const looked = { look: vi.fn() };
  const forecasts = { landOn: vi.fn(async () => undefined), targetsOf: vi.fn(async () => ["main"]) };
  const quitAsk = { quitting: { phase: "asks" as const, sessions: [{ id: "1" }] }, answer: vi.fn() };
  const waitingMessages = { of: vi.fn(() => [{ text: "Then the tests", images: [] }]), keep: vi.fn() };
  const plans = {
    phasesBefore: vi.fn(() => []),
    open: vi.fn(async () => []),
    run: vi.fn(async () => null),
    view: vi.fn(() => null),
    phaseChecks: vi.fn(() => null),
    stop: vi.fn(async () => ({ archived: true as const, files: [] as string[], reverted: false })),
    continuePaused: vi.fn(async () => ({ id: "5", message: "go" })),
    leavePaused: vi.fn(),
    lookingAt: vi.fn(),
    unqueued: vi.fn(),
    writeHandoff: vi.fn(async () => ({ file: "h.md" }) as never),
    saveHandoff: vi.fn(async () => ({ file: "h.md" }) as never),
    startHandoff: vi.fn(async () => ({ id: "5", message: "go" })),
    readHandoff: vi.fn(async () => ({ file: "h.md" }) as never),
    askPhase: vi.fn(async () => "answer"),
    past: vi.fn(async () => []),
  };
  const savedPlans = {
    save: vi.fn(async () => "plan.md"),
    ending: vi.fn(() => ({ phaseEnd: "auto" as const, git: true })),
  };
  const drafts = { draft: vi.fn(async () => null), change: vi.fn(async () => null), cancel: vi.fn() };
  const inbox: { pull: InboxPull | null; ended: "completed" | null; synced: boolean } = {
    pull: null,
    ended: null,
    synced: false,
  };
  const reopenReview = vi.fn(() => "6");
  const flushNeedsYou = vi.fn(async (id: string) => {
    callOrder.push(`flush:${id}`);
  });
  const comeHome = vi.fn(async (id: string) => {
    callOrder.push(`home:${id}`);
    return "7";
  });
  const controlWindow = vi.fn();
  const openExternal = vi.fn(async () => {});
  const keepPageStorage = vi.fn();
  const settings = {
    openAt: vi.fn(() => "home" as const),
    notifications: vi.fn(() => true),
    dockBadge: vi.fn(() => true),
    archivedSessions: vi.fn(() => ["11111111-1111-1111-1111-111111111111"]),
    toggleTheme: vi.fn(async () => {}),
    defaultMode: vi.fn(async () => "default"),
    archivePastSession: vi.fn(async (id: string, archived: boolean) => (archived ? [id] : [])),
    readDiscussions: vi.fn(() => true),
    itemFolder: vi.fn((_at: Pick<SessionItem, "organization" | "project">): string | null => null),
    rememberItemFolder: vi.fn(),
    checkoutOf: vi.fn((_repository: string): string | null => null),
    startsInWorktree: vi.fn(() => false),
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
  const readDefaultModel = vi.fn(overrides.readDefaultModel ?? (async () => "Opus · high"));
  const searchHistory = vi.fn(async () => []);
  const historyPreview = vi.fn(async () => ({ first: "hi", recent: [] }));
  const historyAround = vi.fn(async () => ({ before: [], after: [] }));
  const surfaces = {
    counts: new Map([["11111111-1111-1111-1111-111111111111", { screens: 2, decisions: 1 }]]),
    decisions: [{ id: "a decision" }],
    screens: [{ id: "a screen" }],
  };

  let portSeq = 0;
  const scheduleTrust = vi.fn((_at: string, _schedule: Schedule): string | false | null => null);
  const api = serveSessions<FakePort, FakeEvent, FakeEvent>({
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
    server,
    coordinators,
    limits,
    words: { decided: () => decided },
    landings,
    worktrees,
    workedIn: async () => [repoA],
    workspaceStore,
    cloudSessions,
    cloudWatch,
    originBranches,
    cloudPulls,
    knownFolders,
    templates,
    isTeammates: (cwd) => cwd.endsWith("-pr-7"),
    earlyStarts,
    reviewedIn: (cwd) =>
      cwd.endsWith("-pr-7") ? { key: { organization: "shop", repositoryId: "r1", id: 7 }, ...inbox } : null,
    reopenReview,
    reviews: overrides.reviews ?? reviews,
    skillReviews,
    looked,
    forecasts,
    waitingMessages,
    quitAsk,
    plans,
    savedPlans,
    drafts,
    scheduleTrust,
    flushNeedsYou,
    comeHome,
    pickFolder,
    controlWindow,
    openExternal,
    keepPageStorage,
    settings,
    sessionHostPath: () => join(root, "session-host.js"),
    home,
    homedir: home,
    env: {},
    platform: "linux",
    packaged: false,
    notificationsSupported: () => true,
    log: openLog(logs, "main", 100_000),
    ...(overrides.now ? { now: overrides.now } : {}),
    signIn: () => ({ token: "" }),
    listHistory: async () => historyList,
    folderHistory: async (dir) => (overrides.kept ?? historyList).filter((s) => s.cwd === dir),
    historySession: async (id) => [...historyList, ...(overrides.kept ?? [])].find((s) => s.sessionId === id) ?? null,
    historyMessages: overrides.historyMessages ?? (async () => []),
    readChecklist: overrides.readChecklist ?? (() => []),
    callOutput: overrides.callOutput ?? (async () => null),
    searchHistory,
    historyPreview,
    historyAround,
    readDefaultModel,
    claudeModels: async () => [],
    // Without this the handlers read the surface history in the real home folder.
    readSurfaceHistory: () => surfaces as never,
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
    root,
    api,
    inbox,
    reopenReview,
    home,
    repoA,
    repoB,
    sessions,
    server,
    coordinators,
    decided,
    landings,
    limits,
    workspaceStore,
    cloudSessions,
    cloudWatch,
    pickFolder,
    originBranches,
    cloudPulls,
    knownFolders,
    templates,
    reviews,
    skillReviews,
    looked,
    forecasts,
    waitingMessages,
    quitAsk,
    plans,
    savedPlans,
    drafts,
    scheduleTrust,
    flushNeedsYou,
    comeHome,
    controlWindow,
    openExternal,
    keepPageStorage,
    settings,
    readDefaultModel,
    searchHistory,
    historyPreview,
    historyAround,
    surfaces,
    earlyStarts,
    worktrees,
    createdPorts,
    callOrder,
    invoke,
    invokeRaw,
    emit,
  };
}

describe("main-sessions pure validation helpers", () => {
  it("validates session ids, rename/done/resize payloads, history args, and review args", () => {
    expect(idOf("1")).toBe("1");
    expect(() => idOf(123)).toThrow(/session id/);

    expect(parseRenameArg({ id: "1", title: "Fix" })).toEqual({ id: "1", title: "Fix" });
    expect(() => parseRenameArg({ id: "1", title: 42 })).toThrow(/name must be a string/);
    expect(() => parseRenameArg(null)).toThrow(/name must be a string/);

    expect(parseDoneArg({ id: "1", done: true })).toEqual({ id: "1", done: true });
    expect(() => parseDoneArg({ id: "1", done: "yes" })).toThrow(/whether the session is done/);

    expect(parseResizeArg({ split: "s1", ratio: 0.4 })).toEqual({ split: "s1", ratio: 0.4 });
    expect(() => parseResizeArg({ split: "s1", ratio: "0.4" })).toThrow(/split and place/);

    expect(parseHistorySearchArg({ query: "fix", ids: ["a", "b"] })).toEqual({ query: "fix", ids: ["a", "b"] });
    expect(() => parseHistorySearchArg({ query: "fix", ids: [1] })).toThrow(/history search/);

    const validUuid = "11111111-1111-1111-1111-111111111111";
    expect(parseHistoryArchiveArg({ id: validUuid, archived: true })).toEqual({ id: validUuid, archived: true });
    expect(() => parseHistoryArchiveArg({ id: "../etc", archived: true })).toThrow(/Archiving takes/);
    expect(() => parseHistoryArchiveArg({ id: validUuid, archived: "no" })).toThrow(/Archiving takes/);

    expect(parseReviewScope("session")).toBe("session");
    expect(() => parseReviewScope("everything")).toThrow(/review request/);
    expect(parseReviewScope({ parted: "a".repeat(40) })).toEqual({ parted: "a".repeat(40) });
    for (const parted of ["main", "--output=x", "a".repeat(39), 1]) {
      expect(() => parseReviewScope({ parted })).toThrow(/review request/);
    }
    // The commit says where they parted.
    expect(() => parseReviewScope("parted")).toThrow(/review request/);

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
    const h = createHarness();

    const pageEvent = makeEvent("page");
    h.emit("session:connect", pageEvent, "1");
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
    expect(() => h.invokeRaw("sessions:list", makeEvent("other"))).toThrow(/only for MoonVane's page/);

    await h.invoke("session:archive", "1");
    expect(h.callOrder.slice(0, 2)).toEqual(["flush:1", "archive:1"]);
  });

  it("lists the sessions on your own server beside those here, connects to one, and ends it there", async () => {
    const h = createHarness();
    const [here] = h.sessions.list();
    h.server.list.mockReturnValue([{ ...here, id: "server-1", server: { name: "north" } } as SessionInfo]);
    expect(h.invokeRaw("sessions:list", makeEvent("page"))).toMatchObject([{ id: "1" }, { id: "server-1" }]);
    const page = makeEvent("page");
    h.emit("session:connect", page, "server-1");
    expect(page.sender.messages[0]?.transfer).toHaveLength(1);
    expect(await h.invoke("session:archive", "server-1")).toBeNull();
    // An answer you gave it just now was meant.
    expect(h.callOrder).toEqual(["flush:server-1"]);
    expect(h.server.stop).toHaveBeenCalledWith("server-1");
    expect(h.sessions.archive).not.toHaveBeenCalled();
  });

  it("removes a session's worktree once it is archived, and leaves it to a conversation that goes on in a terminal", async () => {
    const h = createHarness();
    h.sessions.archive.mockImplementation(async (id) => {
      h.callOrder.push(`archive:${id}`);
      h.sessions.list.mockReturnValue([]);
    });
    const listed = h.sessions.list();
    expect(await h.invoke("session:archive", "1", true)).toBeNull();
    expect(h.worktrees.remove).not.toHaveBeenCalled();
    h.sessions.list.mockReturnValue(listed);
    h.callOrder.length = 0;
    expect(await h.invoke("session:archive", "1")).toEqual({ branch: "lanes/4211" });
    // Its own folder is off the list by then, so only another session's can keep it.
    expect(h.callOrder).toEqual(["flush:1", "archive:1", `remove:${listed[0]?.cwd}:0`]);
  });

  it("says that a session's worktree is gone only when Claude ever worked in it", async () => {
    const h = createHarness();
    h.worktrees.remove.mockResolvedValue({ gone: true });
    h.sessions.claudeSession.mockReturnValueOnce("c0ffee");
    expect(await h.invoke("session:archive", "1")).toEqual({ gone: true });
    // Such as one that is still in a coordinator's queue.
    h.sessions.claudeSession.mockReturnValueOnce(null);
    expect(await h.invoke("session:archive", "1")).toBeNull();
  });

  it("starts Claude Code early only in a folder a session may start in, and ends one that a start didn't use", async () => {
    const h = createHarness();
    const ask = { cwd: h.repoB, mode: "plan", model: null, blockedServers: ["azure"] };
    await expect(h.invoke("session:early", ask)).rejects.toThrow("isn't a folder you picked");
    await h.invoke("folders:pick");
    await h.invoke("session:early", { ...ask, cwd: `${h.repoB}-pr-7` });
    h.worktrees.isGone.mockReturnValueOnce(true);
    await h.invoke("session:early", ask);
    expect(h.earlyStarts.begin).not.toHaveBeenCalled();
    await h.invoke("session:early", ask);
    expect(h.earlyStarts.begin).toHaveBeenCalledExactlyOnceWith(
      h.repoB,
      expect.objectContaining({ mode: "plan", model: null, disallowedTools: ["mcp__azure", "mcp__azure__*"] }),
      h.repoB,
    );
    h.earlyStarts.end.mockClear();
    await h.invoke("session:start", { cwd: h.repoB, mode: "plan", model: null, coordinate: true });
    expect(h.earlyStarts.end).toHaveBeenCalledTimes(1);
    await h.invoke("session:early", null);
    expect(h.earlyStarts.end).toHaveBeenCalledTimes(2);
  });

  it("enforces KnownFolders on session:start and hands picked/dropped/recent/history folders safely", async () => {
    const h = createHarness();
    // Arbitrary unknown folder is rejected before sessions.start runs.
    await expect(h.invoke("session:start", { cwd: h.repoB, mode: null, model: null })).rejects.toThrow();
    expect(h.sessions.start).not.toHaveBeenCalled();

    // Non-page frame dropping a folder is ignored.
    h.emit("folders:dropped", makeEvent("other"), h.repoB);
    await expect(h.invoke("session:start", { cwd: h.repoB, mode: null, model: null })).rejects.toThrow();

    // Picking a folder hands it to KnownFolders, enabling session:start.
    expect(await h.invoke("folders:pick")).toBe(h.repoB);
    expect(await h.invoke("session:start", { cwd: h.repoB, mode: "plan", model: "sonnet" })).toBe("2");
    expect(h.sessions.start).toHaveBeenCalledWith(h.repoB, "plan", null, null, "sonnet", null, null, null, []);
  });

  it("checks the folders of what the page schedules, and names its mode there and then", async () => {
    const h = createHarness();
    const when = { days: [1], time: "08:00" };
    const ask = {
      message: "Read them",
      folder: h.repoA,
      folders: [h.repoB],
      mode: null,
      model: null,
      worktree: true,
      when,
    };
    await expect(h.api.checkSchedule(ask)).rejects.toThrow("isn't a folder you picked");
    await h.invoke("folders:pick");
    h.settings.defaultMode.mockResolvedValueOnce("acceptEdits");
    expect(await h.api.checkSchedule(ask)).toEqual({ ...ask, mode: "acceptEdits" });
    // One of the user's own that MoonVane never starts a session in: with nobody there it would do anything.
    h.settings.defaultMode.mockResolvedValueOnce("bypassPermissions");
    expect(await h.api.checkSchedule(ask)).toEqual({ ...ask, mode: "default" });
    const teammates = `${h.repoA}-pr-7`;
    mkdirSync(teammates);
    h.knownFolders.hand([teammates]);
    await expect(h.api.checkSchedule({ ...ask, folder: teammates })).rejects.toThrow("nothing is scheduled there");
  });

  it("has a schedule's earlier runs go to History, with their worktrees, and leaves its latest and other sessions", async () => {
    const h = createHarness();
    const run = (id: string, schedule?: string) => ({ id, cwd: h.repoA, ...(schedule && { schedule }) });
    h.sessions.list.mockReturnValue([run("1"), run("2", "weekdays"), run("3", "daily"), run("4", "weekdays")]);
    const deps = { hasCard: () => false, onFailed: vi.fn() };
    expect(await h.api.putAwayRuns("weekdays", "4", deps)).toBe(1);
    expect(h.callOrder.slice(0, 2)).toEqual(["flush:2", "archive:2"]);
    expect(h.sessions.archive).toHaveBeenCalledExactlyOnceWith("2");
    expect(h.worktrees.remove).toHaveBeenCalledOnce();
  });

  it("leaves a run that you went on with meanwhile, and one that can't go doesn't keep the next", async () => {
    const h = createHarness();
    const run = (id: string) => ({ id, cwd: h.repoA, schedule: "weekdays" });
    h.sessions.list.mockReturnValue([run("1"), run("2"), run("3"), run("4")]);
    h.sessions.runGoes.mockImplementation((id: string) => (id === "1" ? "works" : null));
    h.sessions.archive.mockRejectedValueOnce(new Error("no"));
    const onFailed = vi.fn();
    expect(await h.api.putAwayRuns("weekdays", "4", { hasCard: () => false, onFailed })).toBe(1);
    expect(h.sessions.archive.mock.calls).toEqual([["2"], ["3"]]);
    expect(onFailed).toHaveBeenCalledExactlyOnceWith("2", new Error("no"));
  });

  it("starts what is scheduled in a folder nobody picked since the launch, in a new worktree each time", async () => {
    const h = createHarness();
    const schedule = {
      ...{ id: "weekdays", message: "Read them", folder: h.repoB, folders: [h.repoA], mode: "auto" as const },
      ...{ model: null, worktree: true, when: { days: [1], time: "08:00" }, next: null },
    };
    h.worktrees.makeFor.mockResolvedValueOnce("/profile/worktrees/read-them");
    h.scheduleTrust.mockImplementation((at) => (at === h.repoB ? null : "print"));
    expect((await h.api.startScheduled(schedule)).id).toBe("2");
    // Its worktree went when that was archived.
    expect(h.worktrees.bringBack).toHaveBeenCalledWith(h.repoB);
    expect(h.worktrees.makeFor).toHaveBeenCalledWith(h.repoB, "Read them", expect.any(Function));
    expect(h.sessions.startScheduled).toHaveBeenLastCalledWith(
      "/profile/worktrees/read-them",
      schedule,
      [h.repoA],
      "print",
    );
    const here = { ...schedule, worktree: false };
    await h.api.startScheduled(here);
    expect(h.sessions.startScheduled).toHaveBeenLastCalledWith(h.repoB, here, [h.repoA], null);
    rmSync(h.repoB, { recursive: true });
    await expect(h.api.startScheduled(here)).rejects.toThrow();
    expect(h.sessions.startScheduled).toHaveBeenCalledTimes(2);
  });

  it("starts a session with more folders to work in, and changes them, each one the page was given", async () => {
    const h = createHarness();
    const start = { cwd: h.repoA, mode: null, model: null, folders: [h.repoB, h.repoA] };
    await expect(h.invoke("session:start", start)).rejects.toThrow("isn't a folder you picked");
    expect(() => h.invoke("session:folders", "1", [h.repoB])).toThrow("isn't a folder you picked");
    await h.invoke("folders:pick");
    await h.invoke("session:start", start);
    // Its own folder isn't another one.
    expect(h.sessions.start).toHaveBeenCalledExactlyOnceWith(
      ...[h.repoA, null, null, null, null, null, null, null, [h.repoB]],
    );
    await h.invoke("session:folders", "1", [h.repoA, h.repoB, h.repoB]);
    expect(h.sessions.setFolders).toHaveBeenCalledExactlyOnceWith("1", [h.repoB]);
    await expect(h.invoke("session:start", { ...start, coordinate: true })).rejects.toThrow("on its page");
    expect(() => h.invoke("session:folders", "1", h.repoB)).toThrow("must be a list");
    // Claude could write there.
    const teammates = `${h.repoA}-pr-7`;
    mkdirSync(teammates);
    h.knownFolders.hand([teammates]);
    await expect(h.invoke("session:start", { ...start, folders: [teammates] })).rejects.toThrow("only its review");
    expect(() => h.invoke("session:folders", "1", [teammates])).toThrow("only its review");
  });

  it("counts a session as at work in each folder it has, and lets one that is gone from the disk stay or go", async () => {
    const h = createHarness();
    h.knownFolders.hand([h.repoB]);
    const gone = `${h.repoB}-gone`;
    const [first] = h.sessions.list();
    if (!first) throw new Error("The harness has no session");
    h.sessions.list.mockReturnValue([{ ...first, folders: [h.repoB, gone] }]);
    expect(await h.invoke("folders:read", h.repoB)).toMatchObject({ worktree: { beside: [first.id] } });
    await h.invoke("session:folders", first.id, [gone]);
    expect(h.sessions.setFolders).toHaveBeenLastCalledWith(first.id, [gone]);
    // A worktree that it works in isn't removed under it.
    await h.invoke("history:kept");
    expect(h.worktrees.keptFor).toHaveBeenLastCalledWith(expect.anything(), [first.cwd, h.repoB, gone]);
  });

  it("finds an issue's folder by where its repository is on GitHub, and keeps the issue with the session", async () => {
    const h = createHarness();
    const item = { organization: "Example-Labs/atlas", id: 187, project: "atlas", title: "Paste coordinates" };
    expect(await h.invoke("item:start", item)).toEqual({ folder: null, discussions: true });
    mkdirSync(join(h.repoA, ".git"));
    writeFileSync(
      join(h.repoA, ".git", "config"),
      '[remote "origin"]\n\turl = git@github.com:example-labs/atlas.git\n',
    );
    expect(await h.invoke("item:start", item)).toEqual({ folder: h.repoA, discussions: true });
    await h.invoke("session:start", { cwd: h.repoA, mode: null, model: null, item });
    expect(h.sessions.start).toHaveBeenCalledWith(h.repoA, null, null, null, null, null, item, null, []);
    // The folder you started in last wins.
    h.settings.itemFolder.mockReturnValue(h.repoB);
    expect(await h.invoke("item:start", item)).toMatchObject({ folder: h.repoB });
  });

  it("starts a session from a work item, and hands its project's folder to the page", async () => {
    const h = createHarness();
    const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
    h.settings.itemFolder.mockReturnValueOnce(null).mockReturnValue(h.repoB);
    expect(h.invoke("item:start", item)).toEqual({ folder: null, discussions: true });
    h.settings.readDiscussions.mockReturnValue(false);
    // The folder is one main knows, though the page never picked it since this launch.
    expect(h.invoke("item:start", item)).toEqual({ folder: h.repoB, discussions: false });
    expect(await h.invoke("session:start", { cwd: h.repoB, mode: null, model: null, item })).toBe("2");
    expect(h.sessions.start).toHaveBeenCalledWith(h.repoB, null, null, null, null, null, item, null, []);
    expect(h.settings.rememberItemFolder).toHaveBeenCalledWith(item, h.repoB);
    await h.invoke("session:start", { cwd: h.repoB, item: { ...item, fixesBuild: true } });
    expect(h.settings.rememberItemFolder).toHaveBeenLastCalledWith({ ...item, fixesBuild: true }, h.repoB);
    h.settings.rememberItemFolder.mockClear();
    h.sessions.start.mockRejectedValueOnce(new Error("A teammate's worktree"));
    await expect(h.invoke("session:start", { cwd: h.repoB, item })).rejects.toThrow("worktree");
    expect(h.settings.rememberItemFolder).not.toHaveBeenCalled();
    expect(() => h.invoke("item:start", { organization: "shop" })).toThrow("a name");
    h.settings.itemFolder.mockReturnValue(join(h.repoB, "gone"));
    expect(h.invoke("item:start", item)).toMatchObject({ folder: null });
    // A failed build starts in its repository's checkout, never in the folder of another repository in the project.
    h.settings.itemFolder.mockReturnValue(h.repoB);
    expect(h.invoke("item:start", { ...item, repositoryId: "r1" })).toMatchObject({ folder: null });
    h.settings.checkoutOf.mockReturnValue(h.repoA);
    expect(h.invoke("item:start", { ...item, repositoryId: "r1" })).toMatchObject({ folder: h.repoA });
    expect(h.settings.checkoutOf).toHaveBeenLastCalledWith("shop/r1");
    expect(h.invoke("item:start", item)).toMatchObject({ folder: h.repoB });
    await expect(h.invoke("session:start", { cwd: h.repoB, item: { id: 9108 } })).rejects.toThrow(
      "named by its organization",
    );
  });

  it("starts a session in a new worktree when asked, and nothing when that can't be made", async () => {
    const h = createHarness();
    const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
    const start = { cwd: h.repoA, mode: "plan", model: "opus", item, worktree: "Round the order total" };
    const tree = join(h.repoB, "round-the-order-total");
    h.worktrees.makeFor.mockResolvedValueOnce(tree);
    // Its branch isn't in git yet, and it couldn't start without it.
    const queued = {
      id: "9",
      cwd: h.repoA,
      state: "queued",
      startedAt: 0,
      branch: { name: "lanes/4220", pushed: false },
    };
    h.sessions.list.mockReturnValue([...h.sessions.list(), queued]);
    expect(await h.invoke("session:start", start)).toBe("2");
    expect(h.worktrees.makeFor).toHaveBeenCalledExactlyOnceWith(h.repoA, "Round the order total", expect.any(Function));
    expect(h.worktrees.makeFor.mock.calls[0]?.[2]()).toEqual(["lanes/4220"]);
    expect(h.sessions.start).toHaveBeenCalledExactlyOnceWith(tree, "plan", null, null, "opus", null, item, null, []);
    // The next item of the project starts in the folder you picked, not in this one's worktree.
    expect(h.settings.rememberItemFolder).toHaveBeenCalledWith(item, h.repoA);

    h.worktrees.makeFor.mockRejectedValueOnce(new Error("it has no commit to branch from yet."));
    await expect(h.invoke("session:start", start)).rejects.toThrow("no commit to branch from");
    for (const wrong of [{ worktree: true }, { coordinate: true }, { cwd: h.repoB }, { model: "gpt" }])
      await expect(h.invoke("session:start", { ...start, ...wrong })).rejects.toThrow();
    expect(h.worktrees.makeFor).toHaveBeenCalledTimes(2);
    expect(h.sessions.start).toHaveBeenCalledOnce();
  });

  it("starts the folder's coordinator in place of a session, and says which folder's repository has one", async () => {
    const h = createHarness();
    const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
    const coordinate = { cwd: h.repoA, mode: "auto", model: "opus", item, coordinate: true };
    // Only in a folder main knows, as any session.
    await expect(h.invoke("session:start", { ...coordinate, cwd: h.repoB })).rejects.toThrow();
    await expect(h.invoke("session:start", { ...coordinate, coordinate: "yes" })).rejects.toThrow("a coordinator");
    await expect(h.invoke("session:start", { ...coordinate, model: "gpt" })).rejects.toThrow("model must be");
    const teammates = `${h.repoA}-pr-7`;
    mkdirSync(teammates);
    h.knownFolders.hand([teammates]);
    await expect(h.invoke("session:start", { ...coordinate, cwd: teammates })).rejects.toThrow("no coordinator starts");
    expect(h.coordinators.start).not.toHaveBeenCalled();
    expect(await h.invoke("session:start", coordinate)).toBe("7");
    expect(h.coordinators.start).toHaveBeenCalledWith(h.repoA, { mode: "auto", model: "opus" }, item);
    expect(h.sessions.start).not.toHaveBeenCalled();
    expect(h.settings.rememberItemFolder).toHaveBeenCalledWith(item, h.repoA);

    expect(await h.invoke("folders:read", h.repoA)).not.toHaveProperty("coordinator");
    const its = { id: "7", state: "running", startedAt: 0, coordinator: { mode: "auto", model: "opus" } } as const;
    h.coordinators.of.mockReturnValue({ ...its, cwd: h.repoA });
    h.sessions.list.mockReturnValue([
      { id: "8", cwd: h.repoA, state: "running", startedAt: 0, startedBy: "7" },
      { id: "9", cwd: h.repoA, state: "queued", startedAt: 0, startedBy: "7" },
      { id: "10", cwd: h.repoA, state: "running", startedAt: 0 },
    ]);
    const coordinator = { folder: h.repoA, running: 1, mode: "auto", model: "opus" };
    expect(await h.invoke("folders:read", h.repoA)).toMatchObject({ coordinator });
    // For one that came to work here too it is this repository's folder, not the one it runs in.
    h.coordinators.of.mockReturnValue({ ...its, cwd: "/work/web", folders: [h.repoA] });
    expect(await h.invoke("folders:read", h.repoA)).toMatchObject({ coordinator });
  });

  it("says of a new worktree what it misses, whether the project wants one, and who works in the folder", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q"]);
    const api = join(h.repoA, "api");
    mkdirSync(api);
    const at = (id: string, cwd: string, more: object = {}) => ({ id, cwd, state: "running", ...more });
    h.sessions.list.mockReturnValue([
      at("1", api),
      at("2", h.repoB),
      at("3", h.repoA, { coordinator: {} }),
      at("4", h.repoA, { readOnly: true }),
      at("5", h.repoA, { state: "queued" }),
    ]);
    h.settings.startsInWorktree.mockReturnValue(true);
    h.worktrees.offer.mockResolvedValueOnce({
      brings: ["config/local.json"],
      misses: [".env", "data", "keys", "node_modules"],
    });
    const worktree = { always: true, beside: ["1"] };
    expect(await h.invoke("folders:read", h.repoA)).toMatchObject({
      worktree: {
        ...worktree,
        brings: { names: ["config/local.json"], more: 0 },
        misses: { names: [".env", "data", "keys"], more: 1 },
      },
    });
    h.worktrees.offer.mockResolvedValueOnce({ cant: "repo-a has no commit" });
    const read = await h.invoke("folders:read", h.repoA);
    expect(read).toMatchObject({ worktree: { ...worktree, cant: "repo-a has no commit" } });
    // The next session in a worktree means that very folder.
    h.worktrees.isOne.mockReturnValue(true);
    expect(await h.invoke("folders:read", h.repoA)).toMatchObject({ worktree: { always: false } });
  });

  it("gives a coordinator none of its folder's changes, which it has no Review for", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q", "-b", "main"]);
    writeFileSync(join(h.repoA, "cart.ts"), "export {};\n");
    const [ordinary] = h.sessions.list();
    if (!ordinary) throw new Error("No session");
    const session = { ...ordinary, cwd: h.repoA };
    h.sessions.list.mockReturnValue([session]);
    expect(await h.invoke("session:folder", "1")).toMatchObject({ branch: "main", uncommitted: 1 });
    h.sessions.list.mockReturnValue([Object.assign(session, { coordinator: { mode: null, model: null } })]);
    expect(await h.invoke("session:folder", "1")).toMatchObject({ branch: "main", uncommitted: 0, files: [] });
  });

  it("lists the files of a session's folder and of the others it works in, and of a folder home may use", async () => {
    const h = createHarness();
    for (const repo of [h.repoA, h.repoB]) writeFileSync(join(repo, "cart.ts"), "");
    const [ordinary] = h.sessions.list();
    if (!ordinary) throw new Error("No session");
    h.sessions.list.mockReturnValue([{ ...ordinary, cwd: h.repoA, folders: [h.repoB] }]);
    const files = (folder: string) => ({ folder, paths: ["cart.ts"] });
    expect(await h.invoke("session:files", "1")).toEqual([files(h.repoA), files(h.repoB)]);
    expect(await h.invoke("folders:files", h.repoA)).toEqual([files(h.repoA)]);
    // One that is gone doesn't take the others' files with it.
    rmSync(h.repoB, { recursive: true });
    expect(await h.invoke("session:files", "1")).toEqual([
      files(h.repoA),
      { folder: h.repoB, paths: [], problem: expect.stringContaining("ENOENT") },
    ]);
    await expect(h.invoke("folders:files", tempDir("unknown-"))).rejects.toThrow(/isn't a folder you picked/);
  });

  it("starts a session on your server in the folder's own repository, for a folder you picked", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q", "-b", "main"]);
    execFileSync("git", ["-C", h.repoA, "remote", "add", "origin", "git@github.com:acme/shop-web.git"]);
    const repository = { id: "github.com/acme/shop-web", name: "shop-web" };
    expect(await h.invoke("folders:read", h.repoA)).toMatchObject({ repository });
    expect(h.server.looksFor).toHaveBeenCalledExactlyOnceWith(repository);
    const ask = { cwd: h.repoA, task: "Fix the cart total", mode: "plan", model: null };
    expect(await h.invoke("own-server:start", ask)).toBe("server-s1");
    expect(h.server.startIn).toHaveBeenCalledExactlyOnceWith(repository, ask.task, { mode: "plan", model: null });
    expect(await h.invoke("own-server:start", { ...ask, provider: "antigravity" })).toBe("server-s1");
    expect(h.server.startIn).toHaveBeenLastCalledWith(repository, ask.task, {
      mode: "plan",
      model: null,
      provider: "antigravity",
    });
    expect(() => h.invoke("own-server:start", { ...ask, provider: "other" })).toThrow("A session's provider must be");
    expect(() => h.invoke("own-server:start", { ...ask, task: " " })).toThrow("needs a task");
    expect(() => h.invoke("own-server:start", { ...ask, mode: "any" })).toThrow("A session's mode must be one of");
    expect(() => h.invoke("own-server:start", { ...ask, cwd: tempDir("unknown-") })).toThrow(
      /isn't a folder you picked/,
    );
    expect(h.server.startIn).toHaveBeenCalledTimes(2);
  });

  it("brings a session of your server home once, after the answers that were still on their way to it", async () => {
    const h = createHarness();
    const [first, again] = [h.invoke("own-server:home", "server-1"), h.invoke("own-server:home", "server-1")];
    expect(await Promise.all([first, again])).toEqual(["7", "7"]);
    expect(h.callOrder).toEqual(["flush:server-1", "home:server-1"]);

    // The server packs one at a time, and one that can't come holds up no other.
    h.callOrder.length = 0;
    h.comeHome.mockImplementationOnce(async (id) => {
      await Promise.resolve();
      h.callOrder.push(`not:${id}`);
      throw new Error("A merge is under way");
    });
    const both = [h.invoke("own-server:home", "server-1"), h.invoke("own-server:home", "server-2")];
    await expect(both[0]).rejects.toThrow("A merge is under way");
    await both[1];
    expect(h.callOrder).toEqual(["flush:server-1", "not:server-1", "flush:server-2", "home:server-2"]);
  });

  it("opens claude.ai with the task and the folder's own repository, and refuses a folder that can't go", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q", "-b", "main"]);
    execFileSync("git", ["-C", h.repoA, "remote", "add", "origin", "git@github.com:acme/shop-web.git"]);
    expect(await h.invoke("folders:read", h.repoA)).toMatchObject({
      cloud: { repository: "acme/shop-web", from: null },
    });
    // The row is in the file by the time the browser opens.
    h.openExternal.mockImplementationOnce(async () => {
      expect(JSON.parse(readFileSync(join(h.root, "cloud-sessions.json"), "utf8")).sessions).toHaveLength(1);
    });
    expect(await h.invoke("cloud:open", { cwd: h.repoA, task: "Add a CSV export & tests" })).toBe("cloud-1");
    const row = { id: "cloud-1", name: "Add a CSV export & tests", task: "Add a CSV export & tests" };
    expect(await h.invoke("cloud:list")).toEqual([
      {
        ...{ ...row, repository: "acme/shop-web", folder: h.repoA },
        ...{ branch: "claude/add-a-csv-export-tests", from: null, openedAt: 1_000 },
        ...{ pushed: null, pull: null, home: null, readAt: null, failed: null, unread: null },
      },
    ]);
    // GitHub is read from the first row on, and when the window asks.
    expect(h.cloudWatch.look).toHaveBeenCalledOnce();
    await h.invoke("cloud:check");
    expect(h.cloudWatch.look).toHaveBeenCalledTimes(2);
    const [[link]] = h.openExternal.mock.calls as unknown as [[string]];
    const opened = new URL(link);
    expect(`${opened.origin}${opened.pathname}`).toBe("https://claude.ai/code");
    expect(opened.searchParams.get("repositories")).toBe("acme/shop-web");
    expect(opened.searchParams.get("prompt")).toMatch(
      /^Add a CSV export & tests\n\nHow to report\.[\s\S]*Work on the branch claude\/add-a-csv-export-tests\./,
    );
    // The task again, for one that was never sent.
    await h.invoke("cloud:show", "cloud-1");
    expect(h.openExternal).toHaveBeenLastCalledWith(link);
    expect(() => h.invoke("cloud:show", "cloud-9")).toThrow("No cloud session cloud-9");
    // Nothing is pushed, so its branch holds nothing to list.
    expect(await h.invoke("cloud:work", "cloud-1")).toBeNull();
    expect(() => h.invoke("cloud:work", "cloud-9")).toThrow("No cloud session cloud-9");
    expect(() => h.invoke("cloud:pull", "cloud-1")).toThrow("Add a CSV export & tests has no pull request yet");
    await expect(h.invoke("cloud:diff", "cloud-1")).rejects.toThrow("Nothing is pushed yet");
    expect(() => h.invoke("cloud:lines", "cloud-1", 7)).toThrow("MoonVane got a lines request it can't read.");
    expect(() => h.invoke("cloud:image", "cloud-9", "abc")).toThrow("No cloud session cloud-9");

    // Without a browser to open it in, no row is left.
    h.openExternal.mockRejectedValueOnce(new Error("No browser"));
    await expect(h.invoke("cloud:open", { cwd: h.repoA, task: "Another task" })).rejects.toThrow("No browser");
    expect(await h.invoke("cloud:list")).toHaveLength(1);
    expect(h.cloudWatch.look).toHaveBeenCalledTimes(2);
    await h.invoke("cloud:remove", "cloud-1");
    expect(await h.invoke("cloud:list")).toEqual([]);
    h.openExternal.mockClear();
    // The removed row's session pushed its branch: the next one gets a name of its own.
    h.originBranches.mockResolvedValueOnce({ start: "main", claude: ["claude/add-a-csv-export-tests"] });
    await h.invoke("cloud:open", { cwd: h.repoA, task: "Add a CSV export & tests" });
    expect(await h.invoke("cloud:list")).toMatchObject([{ branch: "claude/add-a-csv-export-tests-2", from: "main" }]);

    await expect(h.invoke("cloud:open", { cwd: h.repoA, task: "  " })).rejects.toThrow("A cloud session needs a task");
    await expect(h.invoke("cloud:open", { cwd: tempDir("unknown-"), task: "Look" })).rejects.toThrow(
      /isn't a folder you picked/,
    );
    execFileSync("git", ["-C", h.repoA, "remote", "set-url", "origin", "https://gitlab.com/acme/shop-api.git"]);
    await expect(h.invoke("cloud:open", { cwd: h.repoA, task: "Look" })).rejects.toThrow(
      "A cloud session clones from GitHub or Azure DevOps, and its origin is gitlab.com/acme/shop-api.",
    );
    expect(h.openExternal).toHaveBeenCalledTimes(1);
  });

  it("points a cloud session at its folder's new place, once it is the same repository (plan CF14)", async () => {
    const h = createHarness();
    const origin = (folder: string, address: string) => {
      execFileSync("git", ["-C", folder, "init", "-q", "-b", "main"]);
      execFileSync("git", ["-C", folder, "remote", "add", "origin", address]);
    };
    origin(h.repoA, "git@github.com:acme/shop-web.git");
    await h.invoke("cloud:open", { cwd: h.repoA, task: "Add a CSV export" });
    const folder = async () => ((await h.invoke("cloud:list")) as CloudRow[])[0]?.folder;
    h.cloudWatch.look.mockClear();

    h.pickFolder.mockResolvedValueOnce(null);
    await h.invoke("cloud:folder", "cloud-1");
    expect(h.pickFolder).toHaveBeenLastCalledWith("Find repo-a");
    h.pickFolder.mockResolvedValueOnce(h.repoB);
    await expect(h.invoke("cloud:folder", "cloud-1")).rejects.toThrow("this folder isn't a git repository");
    origin(h.repoB, "https://github.com/acme/shop-api.git");
    h.pickFolder.mockResolvedValueOnce(h.repoB);
    await expect(h.invoke("cloud:folder", "cloud-1")).rejects.toThrow(
      `${h.repoB} has acme/shop-api, and this session works on acme/shop-web. Pick the folder that has that one.`,
    );
    expect(await folder()).toBe(h.repoA);
    expect(h.cloudWatch.look).not.toHaveBeenCalled();

    // GitHub takes a name in either case.
    execFileSync("git", ["-C", h.repoB, "remote", "set-url", "origin", "https://github.com/Acme/Shop-Web.git"]);
    h.pickFolder.mockResolvedValueOnce(h.repoB);
    await h.invoke("cloud:folder", "cloud-1");
    expect(await folder()).toBe(h.repoB);
    expect(h.cloudWatch.look).toHaveBeenCalledOnce();
  });

  it("opens a cloud session's pull request with the sheet's words, and has it on the row at once", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q", "-b", "main"]);
    execFileSync("git", ["-C", h.repoA, "remote", "add", "origin", "https://dev.azure.com/x/y/_git/z"]);
    await h.invoke("cloud:open", { cwd: h.repoA, task: "Add a CSV export" });
    const its = expect.objectContaining({ id: "cloud-1" });
    const text = { title: "Export the list", description: "It exports." };
    expect(await h.invoke("cloud:pull-draft", "cloud-1", null)).toEqual(text);
    expect(h.cloudPulls.draft).toHaveBeenLastCalledWith(its, null);
    await h.invoke("cloud:pull-draft", "cloud-1", { ...text, asked: "Shorter" });
    expect(h.cloudPulls.draft).toHaveBeenLastCalledWith(its, { now: text, asked: "Shorter" });
    expect(() => h.invoke("cloud:pull-draft", "cloud-1", text)).toThrow("a change it can't read");
    await expect(h.invoke("cloud:pull-open", "cloud-1", { title: "" })).rejects.toThrow("needs a title");
    expect(h.cloudPulls.open).not.toHaveBeenCalled();

    await h.invoke("cloud:pull-open", "cloud-1", text);
    expect(h.cloudPulls.open).toHaveBeenCalledExactlyOnceWith(its, text);
    expect(await h.invoke("cloud:list")).toMatchObject([{ pull: { number: 482 } }]);

    // One that Claude opened meanwhile is on the row too, and your words went nowhere.
    const pull = { number: 479, url: "https://dev.azure.com/x/y/_git/z/pullrequest/479", draft: false, said: null };
    h.cloudPulls.open.mockResolvedValueOnce({ pull, already: true });
    await expect(h.invoke("cloud:pull-open", "cloud-1", text)).rejects.toThrow(
      "claude/add-a-csv-export has pull request 479 on Azure DevOps already, so nothing was sent.",
    );
    expect(await h.invoke("cloud:list")).toMatchObject([{ pull: { number: 479 } }]);
    // It is open, whatever the row's file does.
    vi.spyOn(h.cloudSessions, "openedPull").mockRejectedValueOnce(new Error("The disk is full"));
    await expect(h.invoke("cloud:pull-open", "cloud-1", text)).rejects.toThrow(
      "Pull request 482 is open on Azure DevOps, but MoonVane couldn't save that: The disk is full",
    );
  });

  it("brings a cloud session home to a worktree on its branch, and briefs the session there once", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q", "-b", "main"]);
    execFileSync("git", ["-C", h.repoA, "remote", "add", "origin", "git@github.com:acme/shop-web.git"]);
    await h.invoke("cloud:open", { cwd: h.repoA, task: "Add a CSV export" });
    const cwd = `/profile/worktrees/claude-add-a-csv-export${h.repoA}`;
    // Pressed twice, as from the row's menu: both get the one session.
    const both = [h.invoke("cloud:home", "cloud-1", "go"), h.invoke("cloud:home", "cloud-1", "go")];
    expect(await Promise.all(both)).toEqual([{ session: "2" }, { session: "2" }]);
    expect(h.worktrees.makeOn).toHaveBeenCalledExactlyOnceWith(h.repoA, "claude/add-a-csv-export", { asItIs: false });
    const brief = expect.stringMatching(
      /^This worktree is on the branch claude\/add-a-csv-export[\s\S]*Add a CSV export/,
    );
    expect(h.sessions.startWith).toHaveBeenCalledExactlyOnceWith(cwd, "Add a CSV export", brief);
    expect(await h.invoke("cloud:list")).toMatchObject([{ home: { cwd, at: 1_000 } }]);

    // Asked again while that session is open: the same one, and nothing is said to it twice.
    const open: { id: string; cwd: string }[] = [{ id: "2", cwd }];
    h.sessions.list.mockReturnValue(open);
    expect(await h.invoke("cloud:home", "cloud-1", "go")).toEqual({ session: "2" });
    expect(h.sessions.startWith).toHaveBeenCalledOnce();

    // Without a worktree there is no session, and the row isn't said to be home.
    h.sessions.list.mockReturnValue([]);
    await h.invoke("cloud:open", { cwd: h.repoA, task: "Another task" });
    h.worktrees.makeOn.mockRejectedValueOnce(new Error("shop-web doesn't have origin's claude/another-task yet."));
    await expect(h.invoke("cloud:home", "cloud-2", "go")).rejects.toThrow(
      "doesn't have origin's claude/another-task yet",
    );
    expect(h.sessions.startWith).toHaveBeenCalledOnce();
    expect(await h.invoke("cloud:list")).toMatchObject([{ id: "cloud-2", home: null }, { id: "cloud-1" }]);
    // Its session is listed but couldn't start, as when MoonVane quits by then: the next ask gives that one, not a second.
    const slow = { id: "5", cwd: `/profile/worktrees/claude-another-task${h.repoA}` };
    h.sessions.startWith.mockImplementationOnce(async () => {
      h.sessions.list.mockReturnValue([slow]);
      throw new Error("Session 5 wasn't ready within 30 seconds");
    });
    await expect(h.invoke("cloud:home", "cloud-2", "go")).rejects.toThrow("wasn't ready");
    expect(await h.invoke("cloud:home", "cloud-2", "go")).toEqual({ session: "5" });
    expect(h.sessions.startWith).toHaveBeenCalledTimes(2);
    h.sessions.list.mockReturnValue([]);
    expect(() => h.invoke("cloud:home", "cloud-9", null)).toThrow("No cloud session cloud-9");

    // What it pushed can't be listed in this folder: it comes home all the same, and the brief says why.
    const start = { repository: "acme/shop-web", folder: h.repoA, from: "main" };
    const lost = await h.cloudSessions.add(start, "Translate the error texts", []);
    const pushed = { sha: "3f9c2a1", subject: "Translate the texts", at: 900, ahead: null };
    await h.cloudSessions.saw(lost.id, { pushed, pull: { pull: null } });
    await h.invoke("cloud:home", lost.id, "go");
    const told = expect.stringMatching(/\n\nMoonVane couldn't list what it pushed: git rev-list failed/);
    expect(h.sessions.startWith).toHaveBeenLastCalledWith(expect.any(String), "Translate the error texts", told);
  });

  it("gets what the cloud session pushed after it was brought home, or leaves it (plan CF12)", async () => {
    const h = createHarness();
    const start = { repository: "acme/shop-web", folder: h.repoA, from: null };
    const { id, branch } = await h.cloudSessions.add(start, "Add a CSV export", []);
    const saw = (sha: string, lacks: string[]) =>
      h.cloudSessions.saw(id, {
        ...{ pushed: { sha, subject: "Quote the header row", at: 900, ahead: null }, pull: { pull: null }, lacks },
      });
    await saw("aaa1111", []);
    await expect(h.invoke("cloud:get", id, false, null)).rejects.toThrow("isn't open");
    await h.cloudSessions.broughtHome(id, { cwd: "/worktrees/csv", took: null, sha: "aaa1111", got: true });
    h.sessions.list.mockReturnValue([{ id: "2", cwd: "/worktrees/csv" }]);
    await saw("bbb2222", ["Quote the header row"]);
    const row = async () => ((await h.invoke("cloud:list")) as CloudRow[])[0];

    // New files under a turn that runs are not what Claude read.
    h.sessions.worksIn.mockReturnValueOnce(true);
    await expect(h.invoke("cloud:get", id, false, null)).rejects.toThrow("Claude is at work in that worktree");
    expect(h.worktrees.makeOn).not.toHaveBeenCalled();
    expect(await h.invoke("cloud:get", id, false, null)).toBeNull();
    const still = expect.any(Function);
    expect(h.worktrees.makeOn).toHaveBeenCalledExactlyOnceWith(h.repoA, branch, {
      ...{ sha: "bbb2222", asItIs: false, still },
    });
    expect(await row()).toMatchObject({ home: { left: "bbb2222" } });
    expect((await row())?.lacks).toBeUndefined();
    expect(h.sessions.say).not.toHaveBeenCalled();

    // Both sides have commits: it asks, then has the session merge them.
    await saw("ccc3333", ["Escape line breaks"]);
    h.worktrees.apart.mockResolvedValue({ mine: 1, theirs: 1 });
    expect(await h.invoke("cloud:get", id, false, null)).toEqual({ mine: 1, theirs: 1 });
    expect(await row()).toMatchObject({ home: { left: "bbb2222" }, lacks: ["Escape line breaks"] });
    h.sessions.say.mockReturnValueOnce(false);
    await expect(h.invoke("cloud:get", id, true, null)).rejects.toThrow("isn't running");
    expect(await h.invoke("cloud:get", id, true, null)).toBeNull();
    const told = expect.stringMatching(
      /after it was brought home[\s\S]*Merge origin\/claude\/add-a-csv-export into it/,
    );
    expect(h.sessions.say).toHaveBeenLastCalledWith("2", told, { who: "moonvane", label: "from the cloud" });
    expect(await row()).toMatchObject({ home: { left: "ccc3333" } });
    // Not moved, but with GitHub's branch there to merge.
    expect(h.worktrees.makeOn).toHaveBeenLastCalledWith(h.repoA, branch, { sha: "ccc3333", asItIs: true, still });

    // Two sessions in that worktree: the one whose band asked, else the one that runs.
    h.sessions.list.mockReturnValue(["2", "3"].map((s) => ({ id: s, cwd: "/worktrees/csv" })));
    await h.invoke("cloud:get", id, true, "3");
    expect(h.sessions.say).toHaveBeenLastCalledWith("3", told, expect.anything());
    h.sessions.say.mockReturnValueOnce(false);
    await h.invoke("cloud:get", id, true, null);
    expect(h.sessions.say).toHaveBeenLastCalledWith("3", told, expect.anything());
    // Pressed twice, it is told once.
    h.sessions.say.mockClear();
    await Promise.all([h.invoke("cloud:get", id, true, null), h.invoke("cloud:get", id, true, null)]);
    expect(h.sessions.say).toHaveBeenCalledOnce();

    // A turn that starts while other work in worktrees goes first.
    h.worktrees.apart.mockResolvedValue(null);
    h.worktrees.makeOn.mockImplementationOnce(async (_folder, _branch, how) => {
      h.sessions.worksIn.mockReturnValueOnce(true);
      how?.still?.();
      return "/worktrees/csv";
    });
    await expect(h.invoke("cloud:get", id, false, null)).rejects.toThrow("Claude is at work in that worktree");

    await saw("ddd4444", ["Escape line breaks", "One more"]);
    await h.invoke("cloud:leave", id);
    expect(await row()).toMatchObject({ home: { left: "ddd4444" }, lacks: ["Escape line breaks", "One more"] });
    expect(() => h.invoke("cloud:get", id, "yes", null)).toThrow("can't read");
    expect(() => h.invoke("cloud:get", id, true, 3)).toThrow("can't read");
  });

  it("asks before it brings a session home that isn't simply done, once, and does what you answer", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q", "-b", "main"]);
    const start = { repository: "acme/shop-web", folder: h.repoA, from: null };
    const { id } = await h.cloudSessions.add(start, "Add a CSV export", []);
    const pushed = { sha: "3f9c2a1", subject: "Add the CSV writer", at: 900, ahead: null };
    const pull = { number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true, said: null };
    const says = (what: "asks" | "done") => ({
      pull: { ...pull, said: { what, text: "Archived ones too?", at: 950 } },
    });
    const saw = (seen: { pull: object }) => h.cloudSessions.saw(id, { pushed, pull: seen as never });
    await saw({ pull });
    expect(await h.invoke("cloud:home", id, null)).toEqual({ asks: { said: null, apart: null } });
    await saw(says("asks"));
    expect(await h.invoke("cloud:home", id, null)).toEqual({ asks: { said: "asks", apart: null } });
    // Both sides have commits: that asks too, and is one question with the other.
    h.worktrees.apart.mockResolvedValue({ mine: 1, theirs: 2 });
    expect(await h.invoke("cloud:home", id, "go")).toEqual({ asks: { said: "asks", apart: { mine: 1, theirs: 2 } } });
    await saw(says("done"));
    expect(await h.invoke("cloud:home", id, null)).toEqual({ asks: { said: "done", apart: { mine: 1, theirs: 2 } } });
    expect(h.worktrees.makeOn).not.toHaveBeenCalled();

    expect(await h.invoke("cloud:home", id, "merge")).toEqual({ session: "2" });
    const branch = "claude/add-a-csv-export";
    expect(h.worktrees.makeOn).toHaveBeenCalledExactlyOnceWith(h.repoA, branch, { sha: "3f9c2a1", asItIs: true });
    const merges = expect.stringContaining(`Merge origin/${branch} into it first`);
    expect(h.sessions.startWith).toHaveBeenCalledExactlyOnceWith(expect.any(String), "Add a CSV export", merges);
    await h.invoke("cloud:home", id, "as-is");
    const leaves = expect.stringContaining("Leave them as they are until I say what to do.");
    expect(h.sessions.startWith).toHaveBeenLastCalledWith(expect.any(String), "Add a CSV export", leaves);

    // Done, or closed, and nothing apart: there is nothing to ask.
    h.worktrees.apart.mockResolvedValue(null);
    expect(await h.invoke("cloud:home", id, null)).toEqual({ session: "2" });
    await saw({ pull: { ...pull, ended: { how: "closed", at: 990, into: "main" } } });
    expect(await h.invoke("cloud:home", id, null)).toEqual({ session: "2" });
    expect(() => h.invoke("cloud:home", id, "maybe")).toThrow("maybe");
  });

  it("says where a listed session works", async () => {
    const h = createHarness();
    execFileSync("git", ["-C", h.repoA, "init", "-q", "-b", "main"]);
    const [session] = h.sessions.list();
    if (!session) throw new Error("No session");
    writeFileSync(join(h.repoB, ".git"), "gitdir: /nowhere");
    h.sessions.list.mockReturnValue([Object.assign(session, { cwd: h.repoA, folders: [h.repoB] })]);
    // One that git can't read takes nothing from the other.
    expect(await h.invoke("session:works-in", "1")).toEqual([
      { folder: h.repoA, branch: "main", remote: null },
      { folder: h.repoB, branch: null, remote: null, error: expect.stringContaining("fatal") },
    ]);
    await expect(async () => h.invoke("session:works-in", "9")).rejects.toThrow("No session 9");
  });

  it("adds the folder you pick to a coordinator, and none when you pick none or a teammate's", async () => {
    const h = createHarness();
    await h.invoke("coordinator:add-folder", "1");
    expect(h.coordinators.addFolder).toHaveBeenCalledExactlyOnceWith("1", h.repoB);
    // The page can't say which: main asks you.
    await expect(h.invoke("coordinator:add-folder", { id: "1", folder: h.repoA })).rejects.toThrow("must be a string");
    h.coordinators.addFolder.mockRejectedValueOnce(new Error("shop-docs has a coordinator of its own."));
    await expect(h.invoke("coordinator:add-folder", "1")).rejects.toThrow("shop-docs has a coordinator of its own.");
    const none = createHarness({ pickedFolder: null });
    await none.invoke("coordinator:add-folder", "1");
    expect(none.coordinators.addFolder).not.toHaveBeenCalled();
    const theirs = createHarness({ pickedFolder: "/work/shop-api-pr-7" });
    await expect(theirs.invoke("coordinator:add-folder", "1")).rejects.toThrow(
      "shop-api-pr-7 holds a teammate's pull request, so no coordinator works there.",
    );
    expect(theirs.coordinators.addFolder).not.toHaveBeenCalled();
  });

  it("runs a plan for a work item, and remembers its folder only when it started", async () => {
    const h = createHarness();
    const item = { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" };
    const run = vi.mocked(h.plans.run) as unknown as ReturnType<typeof vi.fn>;
    expect(await h.invoke("plan:run", { cwd: h.repoA, item })).toBeNull();
    expect(h.settings.rememberItemFolder).not.toHaveBeenCalled();
    run.mockResolvedValueOnce({ id: "2", message: "Do phase 1" });
    expect(await h.invoke("plan:run", { cwd: h.repoA, item })).toMatchObject({ id: "2" });
    expect(run).toHaveBeenCalledWith({ cwd: h.repoA, item }, item, []);
    expect(h.settings.rememberItemFolder).toHaveBeenCalledWith(item, h.repoA);
    await h.invoke("plan:run", { cwd: h.repoA });
    expect(run).toHaveBeenLastCalledWith({ cwd: h.repoA }, null, []);
    // Refused before a session is there for the phase.
    run.mockClear();
    const more = { cwd: h.repoA, folders: [h.repoB] };
    await expect(h.invoke("plan:run", more)).rejects.toThrow("isn't a folder you picked");
    expect(run).not.toHaveBeenCalled();
    h.knownFolders.hand([h.repoB]);
    await h.invoke("plan:run", more);
    expect(run).toHaveBeenLastCalledWith(more, null, [h.repoB]);
  });

  it("leaves a teammate's worktree out of the recent folders, and names the repository of your own", async () => {
    const tree = tempDir("repo-");
    mkdirSync(join(tree, "r1-pr-7"));
    mkdirSync(join(tree, "4211-date-filter"));
    const past = (sessionId: string, cwd: string): StoredSession => ({
      sessionId,
      cwd,
      title: "Past work",
      lastModified: 1000,
      gitBranch: null,
    });
    const h = createHarness({ history: [past("a", join(tree, "r1-pr-7")), past("b", tree)] });
    const lane = createHarness({ history: [past("a", join(tree, "4211-date-filter")), past("b", tree)] });
    lane.worktrees.startedIn.mockImplementationOnce(async (list) => list.map((s) => ({ ...s, cwd: tree })));
    expect(await lane.invoke("folders:recent")).toMatchObject([{ path: tree, sessions: 2 }]);
    expect(await h.invoke("folders:recent")).toMatchObject([{ path: tree }]);
    // Nor is it work of yours for a stand-up, which takes only what you worked in since then.
    expect(await h.api.workedInSince(new Date(1000))).toEqual([{ title: "Past work", folder: basename(tree) }]);
    expect(await h.api.workedInSince(new Date(1001))).toEqual([]);
    lane.worktrees.startedIn.mockImplementationOnce(async (list) => list.map((s) => ({ ...s, cwd: tree })));
    expect((await lane.api.workedInSince(new Date(1000))).map((s) => s.folder)).toEqual([
      basename(tree),
      basename(tree),
    ]);
  });

  it("caches claude:default-model for 60s, falls back to null on errors and asks again after one", async () => {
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
    expect(await h.invoke("claude:default-model")).toBe("Model-3");
  });

  it("resolves claude:default-model for a folder from its own .claude/settings.json override (PL15)", async () => {
    const h = createHarness({
      readDefaultModel: async (cwd?: string) => (cwd === h.repoA ? "Sonnet 4.6" : "Opus 4.6 · high"),
    });
    expect(await h.invoke("claude:default-model")).toBe("Opus 4.6 · high");
    expect(await h.invoke("claude:default-model", h.repoA)).toBe("Sonnet 4.6");
    await expect(h.invoke("claude:default-model", "/etc/untrusted-folder")).rejects.toThrow(/folder/i);
  });

  it("routes history, review, workspaces, and window IPC handlers with edge validation", async () => {
    const h = createHarness();

    const past = (await h.invoke("history:list")) as { sessionId: string; screens: number; decisions: number }[];
    expect(past).toHaveLength(1);
    expect(past[0]?.screens).toBe(2);
    expect(past[0]?.decisions).toBe(1);
    expect(past[0]).toMatchObject({ repository: h.repoB });

    // The one past session is archived, and the folder has no git.
    expect(await h.invoke("session:folder", "1")).toEqual({
      branch: null,
      uncommitted: 0,
      files: [],
      earlier: 0,
      last: null,
    });
    expect(await h.invoke("folders:read", h.repoB)).toEqual({
      ...Object(await h.invoke("session:folder", "1")),
      repository: null,
      cloud: {
        refused: "A cloud session clones from GitHub or Azure DevOps, and this folder isn't a git repository.",
      },
      worktree: { always: false, beside: [], brings: { names: [], more: 0 }, misses: { names: [], more: 0 } },
    });
    await expect(h.invoke("folders:read", tempDir("unknown-"))).rejects.toThrow(/isn't a folder you picked/);
    await expect(h.invoke("session:folder", "9")).rejects.toThrow("No session 9");
    await expect(h.invoke("session:folder", 1)).rejects.toThrow(/must be a string/);

    await h.invoke("review:diff", "1", "branch");
    expect(h.reviews.diff).toHaveBeenCalledWith("1", "branch");
    await h.invoke("review:diff", "1", "looked");
    expect(h.reviews.diff).toHaveBeenLastCalledWith("1", "looked");
    expect(() => h.invoke("review:diff", "1", "bogus")).toThrow(/review request/);
    await h.invoke("review:changed", "1");
    expect(h.reviews.changed).toHaveBeenCalledWith("1");
    expect(() => h.invoke("review:changed", 1)).toThrow(/review request/);
    await h.invoke("review:open", "1", "a.ts", 10);
    expect(h.openExternal).toHaveBeenCalledWith("antigravity://file/repo-a/a.ts:10");
    await h.invoke("review:open-change", "1", "web/a.ts", 3);
    expect(h.openExternal).toHaveBeenLastCalledWith("antigravity://file/top/web/a.ts:3");
    await expect(h.invoke("review:open-change", "1", "a.ts", "3")).rejects.toThrow(/open-in-editor/);
    await h.invoke("review:drafts-kept");
    expect(h.keepPageStorage).toHaveBeenCalledOnce();

    h.invoke("workspace:activate", "1");
    expect(h.workspaceStore.activate).toHaveBeenCalledWith("1");
    expect(() => h.invoke("workspace:even", 42)).toThrow(/Even sizes takes a workspace/);

    expect(() => h.invoke("workspace:pin", { session: "1" })).toThrow(/A pin is on or off/);
    expect(() => h.invoke("group:make", { name: "  ", session: "1" })).toThrow(/A group needs a name/);
    expect(() => h.invoke("group:put", { session: "1" })).toThrow(/A group's id must be a string/);
    expect(() => h.invoke("group:order", "g1")).toThrow(/An order is a list of groups/);
    expect(() => h.invoke("workspace:order", ["w1", 2])).toThrow(/An order is a list of workspaces/);

    h.invoke("window:control", "close");
    h.invoke("window:control", "minimize");
    h.invoke("window:control", "maximize");
    expect(h.controlWindow.mock.calls).toEqual([["close"], ["minimize"], ["maximize"]]);
    expect(() => h.invoke("window:control", "fullscreen")).toThrow(/window control request/);
  });
});

describe("what the page asks of main", () => {
  it("tells the page what quitting asks, and takes only its answers", async () => {
    const h = createHarness();
    expect(h.invoke("quit:get")).toBe(h.quitAsk.quitting);
    h.invoke("quit:answer", "later");
    expect(h.quitAsk.answer).toHaveBeenCalledExactlyOnceWith("later");
    expect(() => h.invoke("quit:answer", "yes")).toThrow("stay, now or later");
  });

  it("keeps what a session hasn't been sent by its link, and leaves out one that was just archived", async () => {
    const h = createHarness();
    const listed = h.sessions.list().map((s, i) => ({ ...s, id: String(s.id), link: `link-${i}` }));
    h.sessions.list.mockReturnValue(listed);
    const [session] = listed;
    const messages = [{ text: "Then the tests", images: [] }];
    expect(h.invoke("session:unsent", session?.id)).toEqual(messages);
    expect(h.waitingMessages.of).toHaveBeenCalledExactlyOnceWith(session?.link);
    h.invoke("session:keep-unsent", { id: session?.id, messages });
    expect(h.waitingMessages.keep).toHaveBeenCalledExactlyOnceWith(session?.link, messages, expect.any(Function));
    // What those that are listed, here and on your server, still wait to be sent stays.
    const isThere = h.waitingMessages.keep.mock.calls[0]?.[2];
    expect(["link-0", "server north 1", "link-gone"].map(isThere)).toEqual([true, true, false]);
    h.invoke("session:keep-unsent", { id: "gone", messages });
    expect(h.waitingMessages.keep).toHaveBeenCalledTimes(1);
    h.invoke("session:keep-unsent", { id: "server-1", messages });
    expect(h.waitingMessages.keep).toHaveBeenLastCalledWith("server north 1", messages, expect.any(Function));
    expect(() => h.invoke("session:keep-unsent", { id: session?.id, messages: "x" })).toThrow("Not a list");
  });

  it("makes a session's folder again before it starts the session there, and doesn't start it when that fails", async () => {
    const h = createHarness();
    const [session] = h.sessions.list();
    await h.invoke("session:make-folder", session?.id);
    expect(h.worktrees.makeAgain.mock.calls[0]).toMatchObject([session?.cwd, { checkout: "/work/web" }]);
    expect(h.sessions.restart).toHaveBeenCalledExactlyOnceWith(session?.id);
    h.worktrees.makeAgain.mockRejectedValueOnce(new Error("Its branch is checked out in ~/code/other"));
    await expect(h.invoke("session:make-folder", session?.id)).rejects.toThrow("checked out in");
    expect(h.sessions.restart).toHaveBeenCalledTimes(1);
  });

  it("looks whether you put a session's folder back before it starts the session again", async () => {
    const h = createHarness();
    const [session] = h.sessions.list();
    if (!session) throw new Error("no session");
    await h.invoke("session:restart", session.id);
    expect(h.worktrees.takeBack).not.toHaveBeenCalled();
    h.sessions.list.mockReturnValueOnce([{ ...session, folderGone: {} }]);
    await h.invoke("session:restart", session.id);
    expect(h.worktrees.takeBack).toHaveBeenCalledExactlyOnceWith(session.cwd);
    expect(h.sessions.restart).toHaveBeenCalledTimes(2);
  });

  it.each<[string, unknown[], (h: ReturnType<typeof createHarness>) => unknown, unknown[]]>([
    ["session:stop", ["1"], (h) => h.sessions.stop, ["1"]],
    ["session:restart", ["1"], (h) => h.sessions.restart, ["1"]],
    ["session:rename", [{ id: "1", title: "Login" }], (h) => h.sessions.rename, ["1", "Login"]],
    ["session:done", [{ id: "1", done: true }], (h) => h.sessions.markDone, ["1", true]],
    ["session:look", ["1"], (h) => h.looked.look, ["1"]],
    ["session:look", ["1"], (h) => h.sessions.seePush, ["1"]],
    ["session:look", [null], (h) => h.looked.look, [null]],
    [
      "session:lands-on",
      [{ id: "1", branch: "fix", to: "release/2.4" }],
      (h) => h.forecasts.landOn,
      ["1", "fix", "release/2.4"],
    ],
    ["session:lands-on", [{ id: "1", branch: "fix", to: null }], (h) => h.forecasts.landOn, ["1", "fix", null]],
    ["session:targets", ["1"], (h) => h.forecasts.targetsOf, ["1"]],
    ["workspace:move", [{ session: "1", to: "own" }], (h) => h.workspaceStore.move, ["1", "own"]],
    ["workspace:pin", [{ session: "1", on: true }], (h) => h.workspaceStore.pin, ["1", true]],
    ["workspace:order", [["w2", "w1"]], (h) => h.workspaceStore.order, [["w2", "w1"]]],
    ["group:make", [{ name: " Release 4.2 ", session: "1" }], (h) => h.workspaceStore.makeGroup, ["Release 4.2", "1"]],
    ["group:rename", [{ id: "g1", name: "Later" }], (h) => h.workspaceStore.renameGroup, ["g1", "Later"]],
    ["group:remove", ["g1"], (h) => h.workspaceStore.removeGroup, ["g1"]],
    ["group:order", [["g2", "g1"]], (h) => h.workspaceStore.orderGroups, [["g2", "g1"]]],
    ["group:put", [{ session: "1", id: "g1" }], (h) => h.workspaceStore.putInGroup, ["1", "g1"]],
    ["group:put", [{ session: "1", id: null }], (h) => h.workspaceStore.putInGroup, ["1", null]],
    ["workspace:resize", [{ split: "s1", ratio: 0.4 }], (h) => h.workspaceStore.resize, ["s1", 0.4]],
    ["workspace:even", ["w1"], (h) => h.workspaceStore.even, ["w1"]],
    ["review:done", ["1", []], (h) => h.reviews.reviewed, ["1"]],
    ["review:done", ["1", [SENT]], (h) => h.sessions.commentsSent, ["1", [SENT]]],
    ["review:settle", ["1", 2], (h) => h.sessions.settleComment, ["1", 2]],
    // One on your own server is read and kept there.
    ["review:diff", ["server-1", "branch"], (h) => h.server.reviews.diff, ["server-1", "branch"]],
    ["review:done", ["server-1", []], (h) => h.server.reviews.reviewed, ["server-1"]],
    ["review:done", ["server-1", [SENT]], (h) => h.server.commentsSent, ["server-1", [SENT]]],
    ["review:settle", ["server-1", 2], (h) => h.server.settleComment, ["server-1", 2]],
    [
      "review:tick",
      ["1", "team-review", 2, true, "Name it."],
      (h) => h.sessions.tickFinding,
      ["1", "team-review", 2, { ticked: true, text: "Name it." }],
    ],
    ["review:over", ["1", "team-review"], (h) => h.sessions.reviewOver, ["1", "team-review"]],
    ["history:preview", [PAST], (h) => h.historyPreview, [PAST]],
    ["history:around", [PAST, 1, 2], (h) => h.historyAround, [PAST, 1, 2]],
    ["history:archive", [{ id: PAST, archived: true }], (h) => h.settings.archivePastSession, [PAST, true]],
  ])("%s reaches what does it", async (channel, args, does, told) => {
    const h = createHarness();
    await h.invoke(channel, ...args);
    expect(does(h)).toHaveBeenCalledExactlyOnceWith(...told);
  });

  it("gives the review skills of a session's folder, none where Claude changes no file, and starts one on them", async () => {
    const h = createHarness();
    const [its] = h.sessions.list();
    if (!its) throw new Error("The harness has a session");
    h.sessions.list.mockReturnValue([{ ...its, readOnly: true }]);
    expect(await h.invoke("review:skills", "1")).toEqual([]);
    expect(h.skillReviews.in).not.toHaveBeenCalled();
    h.sessions.list.mockReturnValue([{ ...its, link: "70e6d2b8" }]);
    await h.invoke("review:skills", "1");
    expect(h.skillReviews.in).toHaveBeenCalledExactlyOnceWith(its.cwd);
    expect(await h.invoke("review:start-skill", "1", "team-review")).toBe("4");
    expect(h.skillReviews.startOn).toHaveBeenCalledExactlyOnceWith(its.cwd, "70e6d2b8", "team-review", {
      ...{ from: "tree1", to: "tree2", at: 1_000 },
    });
    await expect(h.invoke("review:start-skill", "9", "team-review")).rejects.toThrow("isn't open any more");
    await expect(h.invoke("review:start-skill", "1", 2)).rejects.toThrow("a review skill it can't read");
  });

  it("reads what was said in a session from Claude Code's own store, and nothing of one without a conversation", async () => {
    const messages = [{ id: "u", role: "user" as const, parts: [] }];
    const historyMessages = vi.fn(async () => messages);
    const checklist: Noted[] = [{ message: "u", items: [{ text: "Add the row", status: "done" }], choices: [] }];
    const readChecklist = vi.fn(() => checklist);
    const h = createHarness({ historyMessages, readChecklist });
    expect(await h.invoke("session:conversation", "1")).toEqual({ messages, checklist, problem: null });
    expect(historyMessages).toHaveBeenCalledExactlyOnceWith(OPEN);
    expect(readChecklist).toHaveBeenCalledExactlyOnceWith(OPEN);
    h.sessions.claudeSession.mockReturnValueOnce(null);
    expect(await h.invoke("session:conversation", "1")).toEqual({ messages: [], checklist: [], problem: null });
  });

  it("still gives what was said in a session whose checklist can't be read, and says why", async () => {
    const messages = [{ id: "u", role: "user" as const, parts: [] }];
    const h = createHarness({
      historyMessages: async () => messages,
      readChecklist: () => {
        throw new Error("EACCES");
      },
    });
    expect(await h.invoke("session:conversation", "1")).toEqual({
      messages,
      checklist: [],
      problem: "The session's checklist can't be shown: EACCES",
    });
  });

  it("reads all that a call gave back from Claude Code's own store, and nothing in a session without a conversation", async () => {
    const callOutput = vi.fn(async () => "all of it");
    const h = createHarness({ callOutput });
    expect(await h.invoke("session:output", { id: "1", call: "toolu_1" })).toBe("all of it");
    expect(callOutput).toHaveBeenCalledExactlyOnceWith(OPEN, "toolu_1");
    h.sessions.storedSession.mockReturnValueOnce(null);
    expect(await h.invoke("session:output", { id: "1", call: "toolu_1" })).toBeNull();
    for (const bad of [null, "1", { id: "1" }, { id: "1", call: 7 }, { call: "toolu_1" }])
      await expect(async () => h.invoke("session:output", bad)).rejects.toThrow();
    expect(callOutput).toHaveBeenCalledTimes(1);
  });

  it("reads an image Claude names in the session that names it, and no other", async () => {
    const h = createHarness();
    const folder = mkdtempSync(join(tmpdir(), "moonvane-images-"));
    writeFileSync(join(folder, "shot.png"), Buffer.from("\x89PNG\r\n\x1a\n and the rest", "latin1"));
    h.sessions.list.mockReturnValue([{ id: "1", cwd: folder }]);
    expect(await h.invoke("session:image", { id: "1", path: "shot.png" })).toMatchObject({
      file: join(folder, "shot.png"),
    });
    await expect(h.invoke("session:image", { id: "2", path: "shot.png" })).rejects.toThrow("No session 2");
    for (const bad of [null, "1", { id: "1" }, { id: "1", path: 7 }, { path: "shot.png" }])
      await expect(async () => h.invoke("session:image", bad)).rejects.toThrow();
  });

  it("refuses an id that isn't one before anything is asked", () => {
    const h = createHarness();
    expect(() => h.invoke("session:stop", 1)).toThrow("A session id must be a string");
    expect(() => h.invoke("session:look", undefined)).toThrow("A session id must be a string");
    expect(() => h.invoke("review:done", null, [])).toThrow("MoonVane got a review it can't read.");
    expect(() => h.invoke("review:done", "1", [{ ...SENT, n: "1" }])).toThrow("MoonVane got a review it can't read.");
    expect(() => h.invoke("review:settle", "1", "2")).toThrow("MoonVane got a comment it can't read.");
    expect(() => h.invoke("review:tick", "1", "team-review", "2", true)).toThrow("a finding it can't read");
    expect(() => h.invoke("review:tick", "1", "team-review", 2, true, 3)).toThrow("a finding it can't read");
    expect(() => h.invoke("review:over", "1", null)).toThrow("a review it can't read");
    expect(() => h.invoke("history:preview", { id: PAST })).toThrow("A past session's id must be a string");
    expect(() => h.invoke("history:around", PAST, "1", 2)).toThrow("with when it asked and when that was answered");
    expect(h.sessions.stop).not.toHaveBeenCalled();
    expect(h.reviews.reviewed).not.toHaveBeenCalled();
    expect(h.historyPreview).not.toHaveBeenCalled();
    expect(h.historyAround).not.toHaveBeenCalled();
  });
});

const SENT = { path: "a.ts", line: 3, removed: false, text: "Why?", n: 1 };
const PAST = "11111111-1111-1111-1111-111111111111";
/** The Claude Code session that the one running session goes on with. */
const OPEN = "33333333-3333-3333-3333-333333333333";
const OLD = "22222222-2222-2222-2222-222222222222";

describe("what coordinators decided", () => {
  it("is read and taken back by the window's page", async () => {
    const h = createHarness();
    expect(await h.invoke("coordinator:limits")).toEqual(h.limits.now());
    await h.invoke("coordinator:raise");
    expect(h.limits.raise).toHaveBeenCalledExactlyOnceWith();
    expect(await h.invoke("coordinator:decided")).toEqual(h.decided);
    expect(await h.invoke("coordinator:take-back", { decision: "d1" })).toBeNull();
    expect(h.coordinators.takeBack).toHaveBeenCalledExactlyOnceWith("d1", false);
    await expect(h.invoke("coordinator:take-back", { id: "d1" })).rejects.toThrow("must be a string");
    await expect(
      h.invoke("coordinator:take-back", { decision: "d1", turn: { since: 1, end: "pause" } }),
    ).rejects.toThrow("stops or");
    expect(h.coordinators.takeBack).toHaveBeenCalledOnce();
  });

  it("takes back nothing while the session works on it, until you say what happens to its turn", async () => {
    const h = createHarness();
    const atWork = { since: 1, first: true, commits: 2 };
    h.coordinators.atWork.mockResolvedValue(atWork);
    expect(await h.invoke("coordinator:take-back", { decision: "d1" })).toEqual(atWork);
    expect(h.coordinators.takeBack).not.toHaveBeenCalled();
    // Another turn than the one you were asked about.
    expect(await h.invoke("coordinator:take-back", { decision: "d1", turn: { since: 0, end: "stop" } })).toEqual(
      atWork,
    );
    expect(h.coordinators.takeBack).not.toHaveBeenCalled();
    expect(await h.invoke("coordinator:take-back", { decision: "d1", turn: { since: 1, end: "stop" } })).toBeNull();
    expect(h.coordinators.takeBack).toHaveBeenCalledExactlyOnceWith("d1", true);
  });

  it("gives the window a coordinator's rules, and adds and removes one", async () => {
    const h = createHarness();
    expect(await h.invoke("coordinator:rules", "1")).toEqual({ words: [], standing: [] });
    await h.invoke("coordinator:add-rule", { id: "1", folder: "/work/web", text: "Go on after a restart" });
    expect(h.coordinators.addRule).toHaveBeenCalledExactlyOnceWith("1", "/work/web", "Go on after a restart");
    await h.invoke("coordinator:remove-rule", { id: "1", folder: "/work/web", rule: "r1" });
    expect(h.coordinators.removeRule).toHaveBeenCalledExactlyOnceWith("1", "/work/web", "r1");
    expect(() => h.invoke("coordinator:add-rule", { id: "1", text: ["x"] })).toThrow("must be a string");
    expect(() => h.invoke("coordinator:remove-rule", { id: "1", rule: 1 })).toThrow("must be a string");
    expect(() => h.invoke("coordinator:add-rule", { id: "1", text: "x" })).toThrow("folder must be a string");
    expect(() => h.invoke("coordinator:remove-rule", { id: "1", rule: "r1" })).toThrow("folder must be a string");
  });

  it("gives the window the order its sessions land in, and moves one by one place", async () => {
    const h = createHarness();
    expect(await h.invoke("coordinator:landing", "1")).toMatchObject([{ folder: "/work/web", onto: "main" }]);
    await h.invoke("coordinator:move", { id: "1", session: "2", by: -1 });
    expect(h.landings.move).toHaveBeenCalledExactlyOnceWith("1", "2", -1);
    expect(() => h.invoke("coordinator:move", { id: "1", session: "2", by: 2 })).toThrow("by 1 or -1");
  });

  it("leaves a session out and puts it back", async () => {
    const h = createHarness();
    await h.invoke("coordinator:leave-out", { id: "1", session: "2", out: true });
    expect(h.landings.leaveOut).toHaveBeenCalledExactlyOnceWith("1", "2", true);
    expect(() => h.invoke("coordinator:leave-out", { id: "1", session: "2" })).toThrow("true or false");
  });

  it("pushes the order the page had, as the page's button asks", async () => {
    const h = createHarness();
    const shown = {
      ...{ folder: "/work/web", onto: "main", to: "/srv/shop-web.git", pulls: false, leaves: ["3"] },
      rows: [
        { session: "2", branch: "lanes/a", tip: "c0ffee", opens: false },
        { session: "3", branch: "lanes/b", tip: "c0ffef", leftOut: true, opens: false },
      ],
    };
    await h.invoke("coordinator:push", { id: "1", shown });
    expect(h.landings.push).toHaveBeenCalledExactlyOnceWith("1", shown);
    await h.invoke("coordinator:push", { id: "1", shown: { ...shown, ready: true } });
    expect(h.landings.push).toHaveBeenLastCalledWith("1", { ...shown, ready: true });
    for (const not of [
      undefined,
      { ...shown, to: 1 },
      { ...shown, pulls: 1 },
      { ...shown, ready: 1 },
      { ...shown, leaves: undefined },
      { ...shown, rows: [{ session: "2", branch: "lanes/a" }] },
    ])
      expect(() => h.invoke("coordinator:push", { id: "1", shown: not })).toThrow("takes the order the page had");
    expect(() => h.invoke("coordinator:push", { id: "1", shown: { ...shown, folder: null } })).toThrow(
      "folder must be a string",
    );
  });

  it("commits what a session has left, as its row's button asks", async () => {
    const h = createHarness();
    await h.invoke("coordinator:commit", { id: "1", session: "2", files: 3 });
    expect(h.landings.commit).toHaveBeenCalledExactlyOnceWith("1", "2", 3);
    expect(() => h.invoke("coordinator:commit", { id: "1", session: "2" })).toThrow("how many files");
  });
});

describe("serveSessions notes channels", () => {
  it("give the window a coordinator's notes, and add, reword and remove one", async () => {
    const h = createHarness();
    expect(await h.invoke("coordinator:notes", "1")).toEqual([{ folder: "/work/web", subjects: [], unread: [] }]);
    await h.invoke("coordinator:add-note", { id: "1", folder: "/work/web", subject: "Reports", text: "In UTC." });
    expect(h.coordinators.addNote).toHaveBeenCalledExactlyOnceWith("1", "/work/web", "Reports", "In UTC.");
    expect(
      await h.invoke("coordinator:edit-note", { id: "1", folder: "/work/web", note: "n1", text: "In UTC+1." }),
    ).toBe("n2");
    expect(h.coordinators.editNote).toHaveBeenCalledExactlyOnceWith("1", "/work/web", "n1", "In UTC+1.");
    await h.invoke("coordinator:remove-note", { id: "1", folder: "/work/web", note: "n1" });
    expect(h.coordinators.removeNote).toHaveBeenCalledExactlyOnceWith("1", "/work/web", "n1");
    for (const [channel, arg] of [
      ["add-note", { subject: null, text: "a" }],
      ["add-note", { subject: "a", text: ["b"] }],
      ["edit-note", { note: "n1", text: 1 }],
      ["edit-note", { text: "a" }],
      ["remove-note", { note: 1 }],
      ["add-note", { subject: "a", text: "b", folder: 1 }],
      ["edit-note", { note: "n1", text: "a", folder: 1 }],
      ["remove-note", { note: "n1", folder: 1 }],
    ] as const)
      expect(() => h.invoke(`coordinator:${channel}`, { id: "1", folder: "/work/web", ...arg })).toThrow(
        "must be a string",
      );
  });
});

describe("serveSessions History channels", () => {
  it("goes on with a past session that History's list no longer reaches", async () => {
    const kept: StoredSession[] = [];
    const h = createHarness({ kept });
    kept.push({ sessionId: OLD, cwd: h.repoA, title: "Work", lastModified: 1, gitBranch: null });
    expect(await h.invoke("history:reopen", OLD)).toBe("3");
    expect(h.sessions.reopen).toHaveBeenCalledWith(h.repoA, OLD);
  });

  it("finds a folder's last session that History's list no longer reaches, never one open now", async () => {
    const kept: StoredSession[] = [];
    const h = createHarness({ kept });
    const work = { cwd: h.repoA, title: "Work", gitBranch: null };
    kept.push({ ...work, sessionId: OLD, lastModified: 1 }, { ...work, sessionId: OPEN, lastModified: 2 });
    expect(await h.invoke("session:folder", "1")).toMatchObject({ earlier: 1, last: { sessionId: OLD } });
  });

  it.each([
    ["history:reopen", "reopen", "3"],
    ["history:continue", "continueFrom", "4"],
  ] as const)("%s starts from the past session, in the folder it ran in", async (channel, method, started) => {
    const h = createHarness();
    expect(await h.invoke(channel, PAST)).toBe(started);
    expect(h.sessions[method]).toHaveBeenCalledWith(h.repoB, PAST);
  });

  it("puts a past session's worktree back for a new session or a question in it, and a template in its repository", async () => {
    const h = createHarness();
    await h.invoke("history:list");
    const away = () => {
      rmSync(h.repoB, { recursive: true, force: true });
      h.worktrees.bringBack.mockClear();
      h.worktrees.bringBack.mockImplementationOnce(async (cwd) => {
        mkdirSync(cwd);
        return true;
      });
    };
    away();
    await h.invoke("session:start", { cwd: h.repoB });
    expect(h.sessions.start).toHaveBeenCalledOnce();
    expect(h.worktrees.remove).not.toHaveBeenCalled();
    away();
    // Once it is answered nobody is in there.
    h.plans.askPhase.mockRejectedValueOnce(new Error("no answer"));
    await expect(h.invoke("handoff:ask", PAST, "Why?")).rejects.toThrow("no answer");
    expect(h.worktrees.remove).toHaveBeenCalledExactlyOnceWith(h.repoB, expect.any(Function));
    expect(h.worktrees.bringBack).toHaveBeenCalledExactlyOnceWith(h.repoB);
    expect(h.plans.askPhase).toHaveBeenCalledWith(PAST, "Why?");
    await h.invoke("handoff:ask", PAST, "Why?");
    expect(h.worktrees.remove).toHaveBeenCalledOnce();
    h.worktrees.removedOf.mockResolvedValueOnce(h.repoA);
    const saved = await h.invoke("surface:save-template", h.repoB, 'surface "s" title="Cache" { text "Hi" }');
    expect(existsSync(join(h.repoA, String(saved)))).toBe(true);
  });

  it("lists a session whose worktree is gone under its repository, and the rest when one can't be told", async () => {
    const h = createHarness();
    h.worktrees.removedOf.mockResolvedValueOnce("/code/shop-web").mockRejectedValueOnce(new Error("bad file"));
    expect(await h.invoke("history:list")).toMatchObject([{ repository: "/code/shop-web" }]);
    expect(await h.invoke("history:list")).toMatchObject([{ repository: h.repoB }]);
    expect(await h.invoke("history:kept")).toEqual({ [PAST]: "2 files not committed" });
    await h.invoke("history:bring-back", PAST);
    expect(h.worktrees.bringBack).toHaveBeenCalledWith(h.repoB);
  });

  it.each([
    ["history:reopen", "reopen"],
    ["history:continue", "continueFrom"],
  ] as const)("%s puts back a worktree that archiving removed, or says why it can't", async (channel, method) => {
    const h = createHarness();
    rmSync(h.repoB, { recursive: true });
    h.worktrees.bringBack.mockRejectedValueOnce(new Error("its branch lanes/4211 is gone since"));
    await expect(h.invoke(channel, PAST)).rejects.toThrow(/its branch lanes\/4211 is gone since/);
    expect(h.sessions[method]).not.toHaveBeenCalled();
    h.worktrees.bringBack.mockImplementationOnce(async (cwd) => {
      mkdirSync(cwd);
      return true;
    });
    await h.invoke(channel, PAST);
    expect(h.sessions[method]).toHaveBeenCalledWith(h.repoB, PAST);
  });

  it.each([
    ["history:reopen", "reopen"],
    ["history:continue", "continueFrom"],
  ] as const)("%s forwards the provider for an Antigravity session", async (channel, method) => {
    const agyId = "agy-session-42";
    const h = createHarness();
    const past = {
      sessionId: agyId,
      cwd: h.repoB,
      title: "Antigravity task",
      lastModified: 2,
      gitBranch: "main",
      provider: "antigravity" as const,
    };
    const h2 = createHarness({ history: [past] });
    await h2.invoke(channel, agyId);
    expect(h2.sessions[method]).toHaveBeenCalledWith(past.cwd, agyId, "antigravity");
  });

  it.each([
    ["history:reopen", "reopen"],
    ["history:continue", "continueFrom"],
  ] as const)("%s refuses an id it can't use and a folder that is gone", async (channel, method) => {
    const h = createHarness();
    await expect(h.invoke(channel, "../../etc")).rejects.toThrow(/Not a Claude Code session id/);
    await expect(h.invoke(channel, 7)).rejects.toThrow(/Not a Claude Code session id/);
    await expect(h.invoke(channel, "22222222-2222-2222-2222-222222222222")).rejects.toThrow(/no longer in/);
    rmSync(h.repoB, { recursive: true });
    await expect(h.invoke(channel, PAST)).rejects.toThrow(/does not exist/);
    expect(h.sessions[method]).not.toHaveBeenCalled();
  });

  it("names a review after its pull request, and reopens it as that pull request's one review", async () => {
    const cwd = "/profile/pull-clones/shop/r1-pr-7";
    const past = { sessionId: PAST, cwd, title: "Is this safe?", lastModified: 1, gitBranch: "HEAD" };
    // As Claude Code gives it: on one line.
    const firstPrompt = "!7 Take card payments  I'm reviewing this pull request";
    const h = createHarness({ history: [{ ...past, firstPrompt }, past] });
    expect(await h.invoke("history:list")).toMatchObject([
      { title: "!7 Take card payments", review: { where: "Azure DevOps hasn't synced yet" } },
      { title: "!7" },
    ]);
    h.inbox.synced = true;
    expect(await h.invoke("history:list")).toMatchObject([
      { title: "!7 Take card payments", review: { where: "Pull request no longer in your inbox" } },
      { title: "!7" },
    ]);
    h.inbox.ended = "completed";
    expect(await h.invoke("history:list")).toMatchObject([{ review: { where: "Pull request completed" } }, {}]);
    h.inbox.pull = { id: 7, title: "Take cards", repository: "web", source: "feature/pay" } as InboxPull;
    expect(await h.invoke("history:list")).toMatchObject([
      { title: "!7 Take cards", review: { where: "web @ feature/pay" } },
      { title: "!7 Take cards" },
    ]);
    expect(await h.invoke("history:reopen", PAST)).toBe("6");
    expect(h.reopenReview).toHaveBeenCalledWith({ organization: "shop", repositoryId: "r1", id: 7 }, PAST);
    await expect(h.invoke("history:continue", PAST)).rejects.toThrow(/one review session/);
    expect(h.sessions.reopen).not.toHaveBeenCalled();
    expect(h.sessions.continueFrom).not.toHaveBeenCalled();
  });

  it("searches the transcripts of the sessions the page names, and refuses a search it can't read", async () => {
    const h = createHarness();
    await h.invoke("history:search", { query: "login", ids: [PAST] });
    expect(h.searchHistory).toHaveBeenCalledWith("login", [PAST]);
    expect(() => h.invoke("history:search", { query: "login", ids: PAST })).toThrow(/history search/);
    expect(() => h.invoke("history:search", { ids: [PAST] })).toThrow(/history search/);
    expect(h.searchHistory).toHaveBeenCalledTimes(1);
  });

  it("saves a surface to the kit of a folder main handed out, and of no other", async () => {
    const h = createHarness();
    const dsl = 'surface "s" title="Cache" { text "Hi" }';
    await expect(h.invoke("surface:save-template", h.repoB, dsl)).rejects.toThrow(/isn't a folder you picked/);
    await h.invoke("history:list");
    await expect(h.invoke("surface:save-template", h.repoB, 7)).rejects.toThrow(/must be a string/);
    expect(await h.invoke("surface:save-template", h.repoB, dsl)).toBe(".moonvane/surfaces/cache.kdl");
    expect(readFileSync(join(h.repoB, ".moonvane/surfaces/cache.kdl"), "utf8")).toBe(dsl);
    expect(h.templates.changed).toHaveBeenCalledOnce();
  });

  it("saves a surface under a name, with what it is for, on the shelf asked for", async () => {
    const h = createHarness();
    const dsl = 'surface "s" title="Late orders last week" { text "Hi" }';
    const as = { name: "Late orders by week", when: "To see which weeks ran late.", shelf: "own" };
    // Your own shelf is in no session's folder, so the folder isn't asked about.
    const own = join(h.templates.library, "late-orders-by-week.kdl");
    expect(await h.invoke("surface:save-template", h.repoB, dsl, as)).toBe(own);
    expect(readFileSync(own, "utf8")).toBe(
      `# template: Late orders by week\n# when: To see which weeks ran late.\n${dsl}`,
    );
    expect(await h.invoke("surface:save-template", h.repoB, dsl, { ...as, when: null })).toBe(
      own.replace(".kdl", "-2.kdl"),
    );

    const project = { ...as, shelf: "project" };
    await expect(h.invoke("surface:save-template", h.repoB, dsl, project)).rejects.toThrow(/isn't a folder you picked/);
    await h.invoke("history:list");
    expect(await h.invoke("surface:save-template", h.repoB, dsl, project)).toBe(
      ".moonvane/surfaces/late-orders-by-week.kdl",
    );
    expect(h.templates.changed).toHaveBeenCalledTimes(3);
    for (const bad of [{ ...as, shelf: "shared" }, { ...as, name: 7 }, { name: "Late orders", shelf: "own" }, "own"])
      await expect(h.invoke("surface:save-template", h.repoB, dsl, bad)).rejects.toThrow(/saved with a name/);
    await expect(h.invoke("surface:save-template", h.repoB, dsl, { ...as, name: " " })).rejects.toThrow(/needs a name/);
  });

  it.each(["surface", "draft"])(
    "goes on reading a project you trusted once a %s you saved makes its kit",
    async (what) => {
      const h = createHarness();
      const dsl = 'surface "s" title="Late orders last week" { text "Hi" }';
      const as = { name: "Late orders by week", when: null, shelf: "project" };
      writeFileSync(join(h.repoB, "CLAUDE.md"), "Small commits.");
      const trusted = h.templates.trusted();
      trusted[h.repoB] = trustFingerprint(h.repoB);
      await h.invoke("history:list");
      // The window lists again once it hears of the file, so the trust is kept by then.
      const listed = () => listShelves(h.templates.library, [h.repoB], trusted, [], {}).projects;
      const heard: unknown[] = [];
      h.templates.changed.mockImplementation(() => heard.push(...listed()));
      if (what === "surface") await h.invoke("surface:save-template", h.repoB, dsl, as);
      else {
        const id = await h.invoke("template-drafts:start", "Which weeks did orders run late?");
        await h.invoke("template-drafts:write", id, dsl);
        await h.invoke("template-drafts:save", id, h.repoB, as);
      }
      expect(heard).toMatchObject([{ trusted: true, templates: [{ name: "Late orders by week" }] }]);
    },
  );

  it("names and saves a draft as a template, the way a surface is saved, and removes it only then", async () => {
    const h = createHarness();
    const dsl = 'surface "s" title="Late orders last week" { text "Hi" }';
    const as = { name: "Late orders by week", when: "To see which weeks ran late.", shelf: "own" };
    const id = String(await h.invoke("template-drafts:start", "Which weeks did orders run late?"));
    const drafts = async () => (await h.invoke("template-drafts:list")) as TemplateDraft[];
    const told = { untold: [], used: [], most: 20, offer: false };

    // With nothing drawn there is no surface to save, and with no name and shelf no way to save it.
    await expect(h.invoke("template-drafts:save", id, null, as)).rejects.toThrow(/Nothing is drawn in this draft yet/);
    await h.invoke("template-drafts:write", id, dsl);
    expect(h.sessions.draftEdited).toHaveBeenCalledExactlyOnceWith(id);
    await expect(h.invoke("template-drafts:save", id, null)).rejects.toThrow(/saved with a name/);
    await expect(h.invoke("template-drafts:save", id, h.repoB, { ...as, shelf: "project" })).rejects.toThrow(
      /isn't a folder you picked/,
    );
    // Each refusal left the draft, and it is no template: no shelf lists it and no session is told of it.
    expect(await drafts()).toMatchObject([{ id, title: "Late orders last week", problem: null }]);
    expect(listShelves(h.templates.library, [h.repoB], {}, [], {})).toMatchObject({
      own: [],
      projects: [{ templates: [] }],
    });
    expect(readSurfaceKit(h.repoB, h.templates.library, told).prompt).toBeNull();
    expect(h.templates.changed).not.toHaveBeenCalled();

    const own = join(h.templates.library, "late-orders-by-week.kdl");
    expect(await h.invoke("template-drafts:save", id, null, as)).toBe(own);
    expect(readFileSync(own, "utf8")).toBe(
      `# template: Late orders by week\n# when: To see which weeks ran late.\n${dsl}`,
    );
    expect(await drafts()).toEqual([]);
    expect(listShelves(h.templates.library, [], {}, [], {}).own).toMatchObject([{ name: "Late orders by week" }]);
    expect(readSurfaceKit(null, h.templates.library, told).prompt).toContain("Late orders by week");
    expect(h.templates.changed).toHaveBeenCalledOnce();
    // Saved, not deleted: nothing went to the trash. Its session is told only now that the draft is gone.
    expect(h.templates.drafts.trash).not.toHaveBeenCalled();
    expect(h.sessions.draftGone).toHaveBeenCalledExactlyOnceWith(id);

    const second = String(await h.invoke("template-drafts:start", "How does an order ship?"));
    await h.invoke("template-drafts:write", second, 'surface "s" title="How an order ships" { text "Packed" }');
    await h.invoke("history:list");
    expect(
      await h.invoke("template-drafts:save", second, h.repoB, { ...as, name: "How an order ships", shelf: "project" }),
    ).toBe(".moonvane/surfaces/how-an-order-ships.kdl");
    expect(existsSync(join(h.repoB, ".moonvane/surfaces/how-an-order-ships.kdl"))).toBe(true);
    expect(await drafts()).toEqual([]);
  });

  it("saves a draft that uses a project's macros on that project's shelf, only while its kit is read", async () => {
    const h = createHarness();
    const kit = join(h.repoB, ".moonvane/surfaces");
    mkdirSync(kit, { recursive: true });
    writeFileSync(join(kit, "macros.kdl"), 'define "order-row" params=["no"] { text $param.no }');
    await h.invoke("history:list");
    const id = String(await h.invoke("template-drafts:start", "Which orders are late?"));
    await h.invoke("template-drafts:write", id, 'surface "s" title="Late orders" { order-row no="1042" }');
    const save = (shelf: string) =>
      h.invoke("template-drafts:save", id, h.repoB, { name: "Late orders", when: null, shelf });
    await expect(save("project")).rejects.toThrow("Unknown primitive 'order-row'");
    h.templates.trusted()[h.repoB] = trustFingerprint(h.repoB);
    // Your own shelf has no macros.
    await expect(save("own")).rejects.toThrow("Unknown primitive 'order-row'");
    expect(await save("project")).toBe(".moonvane/surfaces/late-orders.kdl");
  });

  it("starts the session that makes a draft where you picked, keeps what it draws, and goes on with its talk", async () => {
    const kept: StoredSession[] = [];
    const h = createHarness({ kept });
    const asked = "Which weeks did orders run late?";
    const id = String(await h.invoke("template-drafts:start", asked));
    await expect(h.invoke("template-drafts:talk", id, h.repoB)).rejects.toThrow(/isn't a folder you picked/);
    expect(await h.invoke("template-drafts:talk", id, h.repoA)).toBe("5");
    expect(h.sessions.startMaking).toHaveBeenCalledExactlyOnceWith(h.repoA, id, "New template", { asked });
    h.templates.drafts.changed.mockClear();

    const dsl = 'surface "late" title="Late orders by week" { text $data.note }';
    const sets = { shown: "Last week", others: [{ name: "A week with no orders", data: { note: "" } }] };
    const claude = "1a2b3c4d-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
    h.sessions.list.mockReturnValue([
      { id: "1", cwd: h.repoB },
      { id: "5", cwd: h.repoA, makes: id },
    ]);
    // A session that makes no draft draws a surface like any other.
    h.api.heardMaking("1", { type: "template-draft", surface: "other", dsl: 'surface "other" { text "Hi" }' });
    h.api.heardMaking("5", { type: "template-draft", surface: "late", dsl });
    h.api.heardMaking("5", { type: "template-examples", ...sets });
    h.api.heardMaking("5", { type: "session", id: claude });
    await vi.waitFor(() => expect(h.templates.drafts.changed).toHaveBeenCalledTimes(3));
    expect(await h.invoke("template-drafts:read", id)).toEqual({ dsl, ...sets, mine: false });
    expect(await h.invoke("template-drafts:list")).toMatchObject([{ id, title: "Late orders by week" }]);

    // Open, it is that session. Archived, its talk goes on in its own folder, wherever the window is.
    h.sessions.making.mockResolvedValueOnce("5");
    expect(await h.invoke("template-drafts:talk", id, h.repoB)).toBe("5");
    expect(h.sessions.startMaking).toHaveBeenCalledOnce();
    // A talk Claude Code no longer has is said, and starts no session that couldn't go on.
    await expect(h.invoke("template-drafts:talk", id, h.repoB)).rejects.toThrow(/no longer in Claude Code's history/);
    expect(h.sessions.startMaking).toHaveBeenCalledOnce();
    kept.push({ sessionId: claude, cwd: h.repoA, title: "New template", lastModified: 1, gitBranch: null });
    expect(await h.invoke("template-drafts:talk", id, h.repoB)).toBe("5");
    expect(h.sessions.startMaking).toHaveBeenLastCalledWith(h.repoA, id, "New template", { resume: claude });
    expect(h.worktrees.bringBack).toHaveBeenCalledWith(h.repoA);

    // Deleted while its folder was brought back, the draft gets no session.
    h.worktrees.bringBack.mockImplementationOnce(async () => {
      await h.invoke("template-drafts:delete", id);
      return false;
    });
    await expect(h.invoke("template-drafts:talk", id, h.repoB)).rejects.toThrow("There is no such draft");
    expect(h.sessions.startMaking).toHaveBeenCalledTimes(2);
  });

  it("starts a blank draft's session with no message, keeps your first one, and drops it with its session", async () => {
    const h = createHarness({ kept: [] });
    await h.invoke("session:start", { cwd: h.repoA });
    const drafts = async () => (await h.invoke("template-drafts:list")) as TemplateDraft[];
    const id = String(await h.invoke("template-drafts:start", ""));
    expect(await h.invoke("template-drafts:talk", id, h.repoA)).toBe("5");
    expect(h.sessions.startMaking).toHaveBeenCalledExactlyOnceWith(h.repoA, id, "New template", { asked: null });
    h.sessions.list.mockReturnValue([{ id: "5", cwd: h.repoA, makes: id }]);
    h.api.heardMaking("5", { type: "sent", text: "Refunds a month" });
    await vi.waitFor(async () => expect(await drafts()).toMatchObject([{ id, asked: "Refunds a month" }]));
    await h.invoke("session:archive", "5", false);
    expect(await drafts()).toHaveLength(1);

    const blank = String(await h.invoke("template-drafts:start", ""));
    h.sessions.list.mockReturnValue([{ id: "6", cwd: h.repoA, makes: blank }]);
    await h.invoke("session:archive", "6", false);
    expect(await drafts()).toMatchObject([{ id }]);

    // A session that couldn't start leaves none behind.
    const failed = String(await h.invoke("template-drafts:start", ""));
    h.sessions.startMaking.mockRejectedValueOnce(new Error("Claude Code isn't installed"));
    await expect(h.invoke("template-drafts:talk", failed, h.repoA)).rejects.toThrow("Claude Code isn't installed");
    expect(await drafts()).toMatchObject([{ id }]);
    const nowhere = String(await h.invoke("template-drafts:start", ""));
    await expect(h.invoke("template-drafts:talk", nowhere, "/gone")).rejects.toThrow("does not exist");
    expect(await drafts()).toMatchObject([{ id }]);

    // One that stands in the sidebar as stopped can be started again, and still has its draft.
    const listed = String(await h.invoke("template-drafts:start", ""));
    h.sessions.startMaking.mockImplementationOnce(async () => {
      h.sessions.list.mockReturnValue([{ id: "7", cwd: h.repoA, makes: listed }]);
      throw new Error("The session wasn't ready in time");
    });
    await expect(h.invoke("template-drafts:talk", listed, h.repoA)).rejects.toThrow("wasn't ready in time");
    expect((await drafts()).map((d) => d.id).sort()).toEqual([id, listed].sort());
  });

  it("reopens the talk of a template draft from History as that draft's session, until the draft is gone", async () => {
    const kept: StoredSession[] = [];
    const h = createHarness({ kept });
    kept.push({ sessionId: OLD, cwd: h.repoA, title: "New template", lastModified: 1, gitBranch: null });
    const id = String(await h.invoke("template-drafts:start", "Which weeks did orders run late?"));
    h.sessions.list.mockReturnValue([{ id: "5", cwd: h.repoA, makes: id }]);
    h.api.heardMaking("5", { type: "session", id: OLD });
    await vi.waitFor(() => expect(h.templates.drafts.changed).toHaveBeenCalledTimes(2));

    expect(await h.invoke("history:reopen", OLD)).toBe("5");
    expect(h.sessions.startMaking).toHaveBeenCalledExactlyOnceWith(h.repoA, id, "New template", { resume: OLD });
    expect(h.sessions.reopen).not.toHaveBeenCalled();

    // Deleted, its session is told that it makes none, and its talk is a past session like any other.
    expect(h.sessions.draftGone).not.toHaveBeenCalled();
    await h.invoke("template-drafts:delete", id);
    expect(h.sessions.draftGone).toHaveBeenCalledExactlyOnceWith(id);
    expect(await h.invoke("history:reopen", OLD)).toBe("3");
    expect(h.sessions.reopen).toHaveBeenCalledExactlyOnceWith(h.repoA, OLD);
  });

  it("starts the session that changes a template with the template, and calls it that, also from History", async () => {
    const kept: StoredSession[] = [];
    const h = createHarness({ kept });
    const source = '# template: Late orders by week\nsurface "late" title="Late" { text "Hi" }';
    mkdirSync(h.templates.library, { recursive: true });
    writeFileSync(join(h.templates.library, "late.kdl"), source);
    const id = String(await h.invoke("template-drafts:edit", { shelf: "own", file: "late.kdl" }));
    expect(await h.invoke("template-drafts:talk", id, h.repoA, "Show why they ran late")).toBe("5");
    expect(h.sessions.startMaking).toHaveBeenCalledExactlyOnceWith(h.repoA, id, "Edit template", {
      asked: expect.stringMatching(/“Late orders by week”[\s\S]*surface "late"[\s\S]*Show why they ran late$/),
    });

    kept.push({ sessionId: OLD, cwd: h.repoA, title: "Edit template", lastModified: 1, gitBranch: null });
    h.sessions.list.mockReturnValue([{ id: "5", cwd: h.repoA, makes: id }]);
    h.api.heardMaking("5", { type: "session", id: OLD });
    await vi.waitFor(async () => {
      await h.invoke("history:reopen", OLD);
      expect(h.sessions.startMaking).toHaveBeenLastCalledWith(h.repoA, id, "Edit template", { resume: OLD });
    });
  });

  it("hands the page the past decisions and screens", async () => {
    const h = createHarness();
    expect(await h.invoke("history:decisions")).toBe(h.surfaces.decisions);
    expect(await h.invoke("history:screens")).toBe(h.surfaces.screens);
  });
});

describe("serveSessions Review channels", () => {
  const hunk = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: "add", text: "a" }] };

  it("reads a file's lines only for a session id and a blob id that are strings", async () => {
    const h = createHarness();
    expect(await h.invoke("review:lines", "1", "abc")).toEqual(["a"]);
    expect(h.reviews.lines).toHaveBeenCalledWith("1", "abc");
    expect(() => h.invoke("review:lines", 1, "abc")).toThrow(/lines request/);
    expect(() => h.invoke("review:lines", "1", null)).toThrow(/lines request/);
    expect(h.reviews.lines).toHaveBeenCalledTimes(1);
  });

  it("reads which files are there now only for a session id and paths that are strings", async () => {
    const h = createHarness();
    expect(await h.invoke("review:blobs", "1", ["a.ts", "b.ts"])).toEqual(["abc", null]);
    expect(h.reviews.blobs).toHaveBeenCalledWith("1", ["a.ts", "b.ts"]);
    expect(() => h.invoke("review:blobs", 1, ["a.ts"])).toThrow(/list of files/);
    expect(() => h.invoke("review:blobs", "1", ["a.ts", 2])).toThrow(/list of files/);
    expect(() => h.invoke("review:blobs", "1", "a.ts")).toThrow(/list of files/);
    expect(h.reviews.blobs).toHaveBeenCalledTimes(1);
  });

  it("reads a picture only for a session id and a blob id that are strings", async () => {
    const h = createHarness();
    expect(await h.invoke("review:image", "1", "abc")).toBe("iVBO");
    expect(h.reviews.image).toHaveBeenCalledWith("1", "abc");
    expect(() => h.invoke("review:image", 1, "abc")).toThrow(/image request/);
    expect(() => h.invoke("review:image", "1", null)).toThrow(/image request/);
    expect(h.reviews.image).toHaveBeenCalledTimes(1);
  });

  it("reverts only a hunk it can read, in a session and at a path that are strings", async () => {
    const h = createHarness();
    await h.invoke("review:revert", "1", "a.txt", { ...hunk, extra: "dropped" });
    expect(h.reviews.revert).toHaveBeenCalledWith("1", "a.txt", { ...hunk, section: "" });
    expect(() => h.invoke("review:revert", 1, "a.txt", hunk)).toThrow(/revert request/);
    expect(() => h.invoke("review:revert", "1", ["a.txt"], hunk)).toThrow(/revert request/);
    expect(() => h.invoke("review:revert", "1", "a.txt", { ...hunk, lines: "a" })).toThrow(/hunk it can't read/);
    expect(h.reviews.revert).toHaveBeenCalledTimes(1);
  });

  it("puts back only a list of paths, and hands on what the window read", async () => {
    const h = createHarness();
    expect(await h.invoke("review:since-message", "1", "m1")).toBeNull();
    expect(h.reviews.sinceMessage).toHaveBeenCalledWith("1", "m1");
    await h.invoke("review:put-back", "1", "m1", ["a.txt"], "tree");
    expect(h.reviews.putBack).toHaveBeenCalledExactlyOnceWith("1", "m1", ["a.txt"], "tree");
    for (const paths of ["a.txt", [1], undefined])
      expect(() => h.invoke("review:put-back", "1", "m1", paths, "tree")).toThrow(/list of files it can't read/);
    expect(h.reviews.putBack).toHaveBeenCalledTimes(1);
  });

  it("saves only an edit it can read, in a session and at a path that are strings", async () => {
    const h = createHarness();
    await h.invoke("review:edit", "1", "a.txt", { ...hunk, extra: "dropped" });
    expect(h.reviews.edit).toHaveBeenCalledWith("1", "a.txt", { ...hunk, section: "" });
    expect(() => h.invoke("review:edit", 1, "a.txt", hunk)).toThrow(/edit it can't read/);
    expect(() => h.invoke("review:edit", "1", ["a.txt"], hunk)).toThrow(/edit it can't read/);
    expect(() => h.invoke("review:edit", "1", "a.txt", { ...hunk, lines: "a" })).toThrow(/hunk it can't read/);
    expect(h.reviews.edit).toHaveBeenCalledTimes(1);
  });

  it("never saves an edit outside the session's repository, or in its .git", async () => {
    const reviews = new Reviews();
    const h = createHarness({ reviews });
    execFileSync("git", ["-C", h.repoA, "init", "-q"]);
    const outside = join(h.repoB, "secret.txt");
    writeFileSync(outside, "secret\n");
    writeFileSync(join(h.repoA, "inside.txt"), "secret\n");
    symlinkSync(h.repoB, join(h.repoA, "linked-dir"));
    symlinkSync(outside, join(h.repoA, "linked-file"));
    await reviews.track("1", h.repoA);
    const owned = {
      ...hunk,
      lines: [
        { kind: "del", text: "secret" },
        { kind: "add", text: "owned" },
      ],
    };
    const head = {
      ...hunk,
      lines: [
        { kind: "del", text: "ref: refs/heads/main" },
        { kind: "add", text: "owned" },
      ],
    };
    writeFileSync(join(h.repoA, ".git", "HEAD"), "ref: refs/heads/main\n");
    for (const [path, edit, why] of [
      ["../repo-b/secret.txt", owned, /Not a path in the repository/],
      [outside, owned, /Not a path in the repository/],
      ["linked-dir/secret.txt", owned, /beyond a symbolic link/],
      ["linked-file", owned, /no longer matches linked-file/],
      [".git/HEAD", head, /invalid path/],
    ] as const)
      await expect(h.invoke("review:edit", "1", path, edit)).rejects.toThrow(why);
    expect(readFileSync(outside, "utf8")).toBe("secret\n");
    expect(readFileSync(join(h.repoA, ".git", "HEAD"), "utf8")).toBe("ref: refs/heads/main\n");
    await h.invoke("review:edit", "1", "inside.txt", owned);
    expect(readFileSync(join(h.repoA, "inside.txt"), "utf8")).toBe("owned\n");
  });

  it("never reverts into a file outside the session's repository, or into its .git", async () => {
    const reviews = new Reviews();
    const h = createHarness({ reviews });
    execFileSync("git", ["-C", h.repoA, "init", "-q"]);
    const outside = join(h.repoB, "secret.txt");
    writeFileSync(outside, "secret\n");
    writeFileSync(join(h.repoA, "inside.txt"), "secret\n");
    symlinkSync(h.repoB, join(h.repoA, "linked-dir"));
    symlinkSync(outside, join(h.repoA, "linked-file"));
    await reviews.track("1", h.repoA);

    // Reverting this turns "secret" into "owned".
    const owned = {
      ...hunk,
      lines: [
        { kind: "del", text: "owned" },
        { kind: "add", text: "secret" },
      ],
    };
    for (const path of ["../repo-b/secret.txt", "sub/../../repo-b/secret.txt", outside]) {
      await expect(h.invoke("review:revert", "1", path, owned)).rejects.toThrow(/Not a path in the repository/);
    }
    for (const [path, why] of [
      ["linked-dir/secret.txt", /beyond a symbolic link/],
      ["linked-file", /no longer matches linked-file/],
    ] as const) {
      await expect(h.invoke("review:revert", "1", path, owned)).rejects.toThrow(why);
    }
    expect(readFileSync(outside, "utf8")).toBe("secret\n");

    const config = join(h.repoA, ".git", "config");
    const before = readFileSync(config, "utf8");
    const planted = {
      oldStart: 1,
      oldLines: 2,
      newStart: 1,
      newLines: 1,
      lines: [
        { kind: "context", text: before.split("\n")[0] },
        { kind: "del", text: "\tfsmonitor = touch owned" },
      ],
    };
    await expect(h.invoke("review:revert", "1", ".git/config", planted)).rejects.toThrow(/invalid path/);
    expect(readFileSync(config, "utf8")).toBe(before);

    // The same hunk on a file in the repository lands, so the refusals above aren't a hunk that never applies.
    await h.invoke("review:revert", "1", "inside.txt", owned);
    expect(readFileSync(join(h.repoA, "inside.txt"), "utf8")).toBe("owned\n");
  });

  it("opens nothing for an open-in-editor request it can't read or that leads out of the folder", async () => {
    const reviews = new Reviews();
    const h = createHarness({ reviews });
    await reviews.track("1", h.repoA);
    expect(() => h.invoke("review:open", "1", "a.ts", "10")).toThrow(/open-in-editor/);
    expect(() => h.invoke("review:open", "1", null, 10)).toThrow(/open-in-editor/);
    expect(() => h.invoke("review:open", "1", "../repo-b/a.ts", 10)).toThrow(/isn't a file in/);
    expect(() => h.invoke("review:open", "2", "a.ts", 10)).toThrow(/No session 2/);
    expect(h.openExternal).not.toHaveBeenCalled();
  });
});

describe("serveSessions Plans and Handoffs channels", () => {
  it.each([
    ["plan:get", "view", ["1"]],
    ["phase:get", "phaseChecks", ["1"]],
    ["plan:stop", "stop", ["1"]],
    ["plan:continue", "continuePaused", ["1"]],
    ["plan:leave-paused", "leavePaused", ["1"]],
    ["plan:unqueued", "unqueued", ["1", "Do phase 2"]],
    ["handoff:write", "writeHandoff", ["1"]],
    ["handoff:save", "saveHandoff", ["h.md", { goal: "ship" }]],
    ["handoff:start", "startHandoff", ["h.md", "plan", "opus"]],
    ["handoff:read", "readHandoff", ["h.md"]],
    ["handoff:ask", "askPhase", [PAST, "why?"]],
    ["history:plans", "past", []],
  ] as const)(
    "%s hands its arguments to plans.%s and answers with what that returns",
    async (channel, method, args) => {
      const h = createHarness();
      const answer = { from: method };
      h.plans[method].mockReturnValue(answer as never);
      expect(await h.invoke(channel, ...args)).toBe(answer);
      expect(h.plans[method]).toHaveBeenCalledWith(...args);
    },
  );

  it("hands plan:save and plan:ending to the saved plans", async () => {
    const h = createHarness();
    const draft = { name: "Checkout rewrite", goal: null, phases: [] };
    expect(await h.invoke("plan:save", h.repoA, draft, null)).toBe("plan.md");
    expect(h.savedPlans.save).toHaveBeenCalledWith(h.repoA, draft, null);
    expect(await h.invoke("plan:ending", h.repoA)).toEqual({ phaseEnd: "auto", git: true });
    expect(h.savedPlans.ending).toHaveBeenCalledWith(h.repoA);
  });

  it("hands a goal and a change to drafts, and stops them on cancel", async () => {
    const h = createHarness();
    const answer = { name: "Checkout rewrite", goal: "One page", phases: [] };
    h.drafts.draft.mockResolvedValue(answer as never);
    expect(await h.invoke("plan:draft", h.repoA, "One page")).toBe(answer);
    expect(h.drafts.draft).toHaveBeenCalledWith(h.repoA, "One page");
    await h.invoke("plan:change", h.repoA, answer, "Split it");
    expect(h.drafts.change).toHaveBeenCalledWith(h.repoA, answer, "Split it");
    await h.invoke("plan:draft-cancel");
    expect(h.drafts.cancel).toHaveBeenCalledOnce();
  });

  it("forwards explicit provider when starting a coordinator", async () => {
    const h = createHarness();
    await h.invoke("session:start", {
      cwd: h.repoA,
      mode: null,
      model: null,
      coordinate: true,
      provider: "antigravity",
    });
    expect(h.coordinators.start).toHaveBeenCalledWith(h.repoA, { mode: null, model: null }, null, "antigravity");
  });

  it("forwards past.provider when reopening a pull request review from history", async () => {
    const cwd = "/profile/pull-clones/shop/r1-pr-7";
    const h = createHarness({
      history: [
        {
          sessionId: "agy-review-1",
          title: "PR review",
          cwd,
          lastModified: 1,
          gitBranch: "HEAD",
          provider: "antigravity",
        },
      ],
    });
    await h.invoke("history:reopen", "agy-review-1");
    expect(h.reopenReview).toHaveBeenCalledWith(
      { organization: "shop", repositoryId: "r1", id: 7 },
      "agy-review-1",
      "antigravity",
    );
  });
});

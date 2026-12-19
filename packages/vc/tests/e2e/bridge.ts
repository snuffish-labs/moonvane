import type { KladlerBridge } from "../../../../src/ipc.js";

/** The page's globals the stand-in reaches; `tests/e2e` typechecks without the DOM lib, so they are named here. */
type PageGlobals = {
  kladler: KladlerBridge;
  __kladlerPort?: MessagePort;
  __kladlerToHub(text: unknown): void;
  __kladlerConnect(): Promise<void>;
  postMessage(message: unknown, targetOrigin: string, transfer: MessagePort[]): void;
  location: { origin: string };
};

/**
 * Klådler's preload in a plain browser, run in the page by `bridgeSession`. Typed as the real bridge, so a member the
 * window starts calling fails typecheck here rather than every end-to-end test at run time; members vc's tests never
 * use reject. It names nothing outside itself: the page gets it as source.
 */
export function installKladler(cwd: string): void {
  const page = globalThis as unknown as PageGlobals;
  const off = () => () => {};
  const refused = () => Promise.reject(new Error("vc's end-to-end tests don't do this"));
  page.kladler = {
    connect() {
      const channel = new MessageChannel();
      page.__kladlerPort = channel.port1;
      channel.port1.onmessage = (e) => page.__kladlerToHub(e.data);
      void page
        .__kladlerConnect()
        .then(() =>
          page.postMessage({ type: "kladler:session-port", port: channel.port2 }, page.location.origin, [
            channel.port2,
          ]),
        );
    },
    // Main's one session, which is the Hub's; vc's tests start no others.
    sessions(fn) {
      fn([{ id: "1", cwd, state: "running", startedAt: Date.now() }]);
      return () => {};
    },
    start: async () => "1",
    pathOf: () => "",
    stop: refused,
    restart: refused,
    rename: refused,
    archive: refused,
    markDone: refused,
    // Main's workspaces: the one session in a row of its own.
    workspaces: {
      on(fn) {
        fn([{ id: "w1", root: { kind: "pane", id: "p1", tabs: ["1"], active: "1" }, focus: "1" }]);
        return () => {};
      },
      move: refused,
      activate: async () => {},
      resize: refused,
      even: refused,
    },
    pickFolder: async () => null,
    // The New session sheet: its one recent folder is the Hub's, and "starting" it gives back the Hub's session.
    recentFolders: async () => [{ path: cwd, name: "project", lastUsed: Date.now(), sessions: 1 }],
    setupChecks: async () => [],
    openAt: async () => "last",
    openSettings: refused,
    toggleTheme: refused,
    claudeDefaultMode: async () => null,
    claudeDefaultModel: async () => "Opus 5.5 · high",
    // Main's Needs you queue across sessions; vc's tests answer cards in the session's own chat.
    needsYou: {
      onQueue(fn) {
        fn([], []);
        return () => {};
      },
      answer: async () => false,
      hold: async () => null,
      undo: async () => false,
      onJump: off,
      onChime: off,
      open: refused,
      next: async () => null,
      onEarlier(fn) {
        fn([]);
        return () => {};
      },
    },
    history: {
      list: async () => [],
      screens: async () => [],
      decisions: async () => [],
      search: async () => [],
      archived: async () => [],
      archive: refused,
      preview: refused,
      reopen: refused,
      continueFrom: refused,
      plans: async () => [],
    },
    // The Review tab's diff from main and its review point.
    review: {
      diff: async () => [],
      reviewed: async () => undefined,
      lines: async () => [],
      revert: refused,
      open: refused,
    },
    handoff: { write: refused, save: refused, start: refused, read: refused, ask: refused },
    // Main's plan runs: the Hub's session runs no plan's phase.
    plan: {
      run: refused,
      stop: refused,
      watch(_id, fn) {
        fn(null);
        return () => {};
      },
      onPhaseDone(_id, fn) {
        fn(null);
        return () => {};
      },
      onPhaseNext: off,
    },
    spendByDay: async () => [],
    // The usage meters' warning level from Settings.
    onUsageWarning(fn) {
      fn(80);
      return () => {};
    },
    // Settings › Sessions' Suggest a handoff at; the Hub's session runs no plan, so the meter never shows it.
    onHandoffAt(fn) {
      fn(60);
      return () => {};
    },
    onWorkingSpinner(fn) {
      fn("twinkle");
      return () => {};
    },
    // Settings › Vim, at its defaults.
    onVimKeys(fn) {
      fn({
        vimKeys: true,
        modeChip: true,
        leaveField: "esc",
        leaderPause: 400,
        hintLetters: "home-row",
        listWrap: false,
        hlPanes: "after-space",
        keys: { leader: "Space", hints: "f", command: ":" },
      });
      return () => {};
    },
    errors: {
      onChange(fn) {
        fn([]);
        return () => {};
      },
      dismiss: async () => {},
    },
    settings: {
      onChange: off,
      onFind: off,
      set: refused,
      about: refused,
      removeRule: refused,
      forgetFolder: refused,
      repos: async () => [],
      neverRead: refused,
      readAgain: refused,
      pickRepoCheckout: refused,
      clearRepoCheckout: refused,
      revealLogs: refused,
      copyDiagnostics: refused,
      openKeyMap: refused,
      resetKeyMap: refused,
      projects: async () => [],
      setProject: refused,
      devOps: { account: refused, signIn: refused, signOut: refused },
    },
    pulls: {
      onChange(fn) {
        fn({ state: "signed-out" });
        return () => {};
      },
      diff: async () => [],
      lines: async () => [],
      threads: async () => [],
      iterations: async () => [],
      pushRead: refused,
      ask: refused,
      post: refused,
      fix: refused,
      reply: refused,
      fixState: async () => null,
      push: refused,
      bringIn: refused,
      askReReview: refused,
      suggest: async () => [],
      onComments(fn) {
        fn([]);
        return () => {};
      },
      seen: async () => undefined,
      read: async () => undefined,
      openFile: refused,
      onRepoCheckouts(fn) {
        fn({});
        return () => {};
      },
    },
    // Help › Send feedback is main's menu; vc's tests never open it.
    feedback: { onOpen: off, send: refused, ask: () => undefined },
  };
}

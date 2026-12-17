// Klådler's preload for its page. A sandboxed preload is CommonJS and can require only Electron, so the channel
// names are written here and in main.ts alike; the smoke test fails if they differ. The bridge's type is src/ipc.ts.

import electron = require("electron");

import type { KladlerBridge } from "./ipc.js";

const { ipcRenderer, webUtils } = electron;

const bridge: KladlerBridge = {
  connect: (id) => ipcRenderer.send("session:connect", id),
  sessions(fn) {
    const listener = (_e: unknown, list: Parameters<typeof fn>[0]) => fn(list);
    ipcRenderer.on("sessions:changed", listener);
    void ipcRenderer.invoke("sessions:list").then(fn);
    return () => ipcRenderer.off("sessions:changed", listener);
  },
  start: (cwd, mode, model) => ipcRenderer.invoke("session:start", { cwd, mode: mode ?? null, model: model ?? null }),
  pathOf: (file) => {
    const path = webUtils.getPathForFile(file);
    // Main starts sessions only in folders it knows: this is how it learns of one the user dropped.
    if (path) ipcRenderer.send("folders:dropped", path);
    return path;
  },
  stop: (id) => ipcRenderer.invoke("session:stop", id),
  restart: (id) => ipcRenderer.invoke("session:restart", id),
  rename: (id, title) => ipcRenderer.invoke("session:rename", { id, title }),
  archive: (id) => ipcRenderer.invoke("session:archive", id),
  markDone: (id, done) => ipcRenderer.invoke("session:done", { id, done }),
  workspaces: {
    on(fn, onError) {
      // As onUsageWarning: the first reply is stale once a push has come, and unwanted after unsubscribing.
      let current = true;
      const listener = (_e: unknown, rows: Parameters<typeof fn>[0]) => {
        current = false;
        fn(rows);
      };
      ipcRenderer.on("workspaces:changed", listener);
      ipcRenderer.invoke("workspaces:list").then(
        (rows: Parameters<typeof fn>[0]) => current && fn(rows),
        (err: unknown) => current && onError(err instanceof Error ? err : new Error(String(err))),
      );
      return () => {
        current = false;
        ipcRenderer.off("workspaces:changed", listener);
      };
    },
    move: (session, to) => ipcRenderer.invoke("workspace:move", { session, to }),
    activate: (session) => ipcRenderer.invoke("workspace:activate", session),
    resize: (split, ratio) => ipcRenderer.invoke("workspace:resize", { split, ratio }),
    even: (row) => ipcRenderer.invoke("workspace:even", row),
  },
  pickFolder: () => ipcRenderer.invoke("folders:pick"),
  recentFolders: () => ipcRenderer.invoke("folders:recent"),
  setupChecks: () => ipcRenderer.invoke("setup:checks"),
  openAt: () => ipcRenderer.invoke("launch:open-at"),
  claudeDefaultMode: (cwd) => ipcRenderer.invoke("claude:default-mode", cwd),
  claudeDefaultModel: () => ipcRenderer.invoke("claude:default-model"),
  needsYou: {
    onQueue(fn) {
      type Queue = Parameters<typeof fn>[0];
      const listener = (_e: unknown, waiting: Queue, sending: Queue) => fn(waiting, sending);
      ipcRenderer.on("needs-you:queue", listener);
      // The pushes only say what changed after this; the current queue comes first.
      void ipcRenderer
        .invoke("needs-you:get")
        .then((q: { waiting: Queue; sending: Queue }) => fn(q.waiting, q.sending));
      return () => ipcRenderer.off("needs-you:queue", listener);
    },
    answer: (sessionId, msg) => ipcRenderer.invoke("needs-you:answer", sessionId, msg),
    hold: (sessionId, msg) => ipcRenderer.invoke("needs-you:hold", sessionId, msg),
    undo: (cardId) => ipcRenderer.invoke("needs-you:undo", cardId),
    open: (cardId) => ipcRenderer.invoke("needs-you:open", cardId),
    onJump(fn) {
      const listener = (_e: unknown, cardId: string | null) => fn(cardId);
      ipcRenderer.on("needs-you:jump", listener);
      return () => ipcRenderer.off("needs-you:jump", listener);
    },
    onChime(fn) {
      const listener = () => fn();
      ipcRenderer.on("needs-you:chime", listener);
      return () => ipcRenderer.off("needs-you:chime", listener);
    },
    next: (cardId) => ipcRenderer.invoke("needs-you:next", cardId),
    onEarlier(fn) {
      type Asks = Parameters<typeof fn>[0];
      const listener = (_e: unknown, asks: Asks) => fn(asks);
      ipcRenderer.on("needs-you:earlier", listener);
      void ipcRenderer.invoke("needs-you:earlier-get").then((asks: Asks) => fn(asks));
      return () => ipcRenderer.off("needs-you:earlier", listener);
    },
  },
  openSettings: (find) => ipcRenderer.invoke("settings:open", find),
  toggleTheme: () => ipcRenderer.invoke("theme:toggle"),
  history: {
    list: () => ipcRenderer.invoke("history:list"),
    screens: () => ipcRenderer.invoke("history:screens"),
    decisions: () => ipcRenderer.invoke("history:decisions"),
    search: (query, ids) => ipcRenderer.invoke("history:search", { query, ids }),
    preview: (sessionId) => ipcRenderer.invoke("history:preview", sessionId),
    archived: () => ipcRenderer.invoke("history:archived"),
    archive: (sessionId, archived) => ipcRenderer.invoke("history:archive", { id: sessionId, archived }),
    reopen: (sessionId) => ipcRenderer.invoke("history:reopen", sessionId),
    continueFrom: (sessionId) => ipcRenderer.invoke("history:continue", sessionId),
    plans: () => ipcRenderer.invoke("history:plans"),
  },
  spendByDay: () => ipcRenderer.invoke("usage:days"),
  onUsageWarning(fn, onError) {
    // The first reply is stale once a change has come, and unwanted once the caller has unsubscribed.
    let current = true;
    const listener = (_e: unknown, percent: number | null) => {
      current = false;
      fn(percent);
    };
    ipcRenderer.on("usage:warning-changed", listener);
    ipcRenderer.invoke("usage:warning").then(
      (percent: number | null) => current && fn(percent),
      (err: unknown) => current && onError(err instanceof Error ? err : new Error(String(err))),
    );
    return () => {
      current = false;
      ipcRenderer.off("usage:warning-changed", listener);
    };
  },
  onHandoffAt(fn, onError) {
    // As onUsageWarning: the first reply is stale once a change has come, and unwanted after unsubscribing.
    let current = true;
    const listener = (_e: unknown, percent: number) => {
      current = false;
      fn(percent);
    };
    ipcRenderer.on("handoff:at-changed", listener);
    ipcRenderer.invoke("handoff:at").then(
      (percent: number) => current && fn(percent),
      (err: unknown) => current && onError(err instanceof Error ? err : new Error(String(err))),
    );
    return () => {
      current = false;
      ipcRenderer.off("handoff:at-changed", listener);
    };
  },
  onWorkingSpinner(fn, onError) {
    // As onUsageWarning: the first reply is stale once a change has come, and unwanted after unsubscribing.
    let current = true;
    const listener = (_e: unknown, spinner: Parameters<typeof fn>[0]) => {
      current = false;
      fn(spinner);
    };
    ipcRenderer.on("look:spinner-changed", listener);
    ipcRenderer.invoke("look:spinner").then(
      (spinner: Parameters<typeof fn>[0]) => current && fn(spinner),
      (err: unknown) => current && onError(err instanceof Error ? err : new Error(String(err))),
    );
    return () => {
      current = false;
      ipcRenderer.off("look:spinner-changed", listener);
    };
  },
  onVimKeys(fn, onError) {
    // As onUsageWarning: the first reply is stale once a change has come, and unwanted after unsubscribing.
    let current = true;
    const listener = (_e: unknown, vim: Parameters<typeof fn>[0]) => {
      current = false;
      fn(vim);
    };
    ipcRenderer.on("keys:vim-changed", listener);
    ipcRenderer.invoke("keys:vim").then(
      (vim: Parameters<typeof fn>[0]) => current && fn(vim),
      (err: unknown) => current && onError(err instanceof Error ? err : new Error(String(err))),
    );
    return () => {
      current = false;
      ipcRenderer.off("keys:vim-changed", listener);
    };
  },
  feedback: {
    onOpen(fn) {
      const listener = (_e: unknown, shot: string, folder: string, repo: string) => fn(shot, folder, repo);
      ipcRenderer.on("feedback:open", listener);
      return () => ipcRenderer.off("feedback:open", listener);
    },
    send: (report) => ipcRenderer.invoke("feedback:send", report),
    ask: () => ipcRenderer.send("feedback:ask"),
  },
  pulls: {
    onChange(fn, onError) {
      // As onUsageWarning: the first reply is stale once a push has come, and unwanted after unsubscribing.
      let current = true;
      const listener = (_e: unknown, inbox: Parameters<typeof fn>[0]) => {
        current = false;
        fn(inbox);
      };
      ipcRenderer.on("pulls:changed", listener);
      ipcRenderer.invoke("pulls:get").then(
        (inbox: Parameters<typeof fn>[0]) => current && fn(inbox),
        (err: unknown) => current && onError(err instanceof Error ? err : new Error(String(err))),
      );
      return () => {
        current = false;
        ipcRenderer.off("pulls:changed", listener);
      };
    },
    diff: (pull, range) =>
      ipcRenderer.invoke("pulls:diff", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
        range,
      }),
    lines: (blob) => ipcRenderer.invoke("pulls:lines", blob),
    fixState: (pull) =>
      ipcRenderer.invoke("pulls:fix-state", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    push: (pull) =>
      ipcRenderer.invoke("pulls:push", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    bringIn: (pull) =>
      ipcRenderer.invoke("pulls:bring-in", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    askReReview: (pull, text) =>
      ipcRenderer.invoke("pulls:re-review", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
        text,
      }),
    suggest: (pull) =>
      ipcRenderer.invoke("pulls:suggest", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    onComments(fn, onError) {
      // As onChange: the first reply is stale once a push has come, and unwanted after unsubscribing.
      let current = true;
      const listener = (_e: unknown, comments: Parameters<typeof fn>[0]) => {
        current = false;
        fn(comments);
      };
      ipcRenderer.on("pulls:comments-changed", listener);
      ipcRenderer.invoke("pulls:comments").then(
        (comments: Parameters<typeof fn>[0]) => current && fn(comments),
        (err: unknown) => current && onError(err instanceof Error ? err : new Error(String(err))),
      );
      return () => {
        current = false;
        ipcRenderer.off("pulls:comments-changed", listener);
      };
    },
    seen: (pull) =>
      ipcRenderer.invoke("pulls:seen", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    read: (pull) =>
      ipcRenderer.invoke("pulls:read", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    reply: (pull, reply) =>
      ipcRenderer.invoke("pulls:reply", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
        ...reply,
      }),
    fix: (pull) =>
      ipcRenderer.invoke("pulls:fix", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    threads: (pull) =>
      ipcRenderer.invoke("pulls:threads", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    iterations: (pull) =>
      ipcRenderer.invoke("pulls:iterations", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
      }),
    ask: (pull, question, history) =>
      ipcRenderer.invoke("pulls:ask", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
        question,
        history,
      }),
    pushRead: (pull, range) =>
      ipcRenderer.invoke("pulls:push-read", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
        range,
      }),
    post: (pull, comments, settles, vote) =>
      ipcRenderer.invoke("pulls:post", {
        organization: pull.organization,
        repositoryId: pull.repositoryId,
        id: pull.id,
        comments,
        settles,
        vote,
      }),
  },
  review: {
    diff: (sessionId, scope) => ipcRenderer.invoke("review:diff", sessionId, scope),
    reviewed: (sessionId) => ipcRenderer.invoke("review:done", sessionId),
    lines: (sessionId, blob) => ipcRenderer.invoke("review:lines", sessionId, blob),
    revert: (sessionId, path, hunk) => ipcRenderer.invoke("review:revert", sessionId, path, hunk),
    open: (sessionId, path, line) => ipcRenderer.invoke("review:open", sessionId, path, line),
  },
  handoff: {
    write: (sessionId) => ipcRenderer.invoke("handoff:write", sessionId),
    save: (file, outline) => ipcRenderer.invoke("handoff:save", file, outline),
    start: (file, mode, model) => ipcRenderer.invoke("handoff:start", file, mode ?? null, model ?? null),
    read: (file) => ipcRenderer.invoke("handoff:read", file),
    ask: (from, question) => ipcRenderer.invoke("handoff:ask", from, question),
  },
  plan: {
    run: (cwd, mode, model) => ipcRenderer.invoke("plan:run", { cwd, mode: mode ?? null, model: model ?? null }),
    watch(id, fn) {
      type View = Parameters<typeof fn>[0];
      const listener = (_e: unknown, from: string, view: View) => from === id && fn(view);
      ipcRenderer.on("plan:changed", listener);
      void ipcRenderer.invoke("plan:get", id).then(fn);
      return () => ipcRenderer.off("plan:changed", listener);
    },
    onPhaseDone(id, fn) {
      type Done = Parameters<typeof fn>[0];
      const listener = (_e: unknown, from: string, done: Done) => from === id && fn(done);
      ipcRenderer.on("phase:done", listener);
      void ipcRenderer.invoke("phase:get", id).then(fn);
      return () => ipcRenderer.off("phase:done", listener);
    },
    stop: (id) => ipcRenderer.invoke("plan:stop", id),
    onPhaseNext(fn) {
      const listener = (_e: unknown, next: Parameters<typeof fn>[0]) => fn(next);
      ipcRenderer.on("phase:next", listener);
      return () => ipcRenderer.off("phase:next", listener);
    },
  },
  settings: {
    onChange(fn) {
      const listener = (_e: unknown, settings: Parameters<typeof fn>[0]) => fn(settings);
      ipcRenderer.on("settings:changed", listener);
      void ipcRenderer.invoke("settings:get").then(fn);
      return () => ipcRenderer.off("settings:changed", listener);
    },
    onFind(fn) {
      // Main only nudges; the page takes the find itself, so one asked before the page listens isn't lost.
      const take = () =>
        void ipcRenderer.invoke("settings:take-find").then((text: string | null) => {
          if (text !== null) fn(text);
        });
      ipcRenderer.on("settings:find", take);
      take();
      return () => ipcRenderer.off("settings:find", take);
    },
    set: (key, value) => ipcRenderer.invoke("settings:set", key, value),
    removeRule: (list, rule) => ipcRenderer.invoke("settings:set", "removeRule", { list, rule }),
    forgetFolder: (cwd) => ipcRenderer.invoke("settings:set", "forgetFolder", cwd),
    repos: () => ipcRenderer.invoke("settings:repos"),
    neverRead: (key) => ipcRenderer.invoke("settings:set", "neverRead", key),
    readAgain: (key) => ipcRenderer.invoke("settings:set", "readAgain", key),
    openKeyMap: () => ipcRenderer.invoke("settings:open-keys"),
    resetKeyMap: () => ipcRenderer.invoke("settings:set", "resetKeys", null),
    revealLogs: () => ipcRenderer.invoke("settings:reveal-logs"),
    about: () => ipcRenderer.invoke("settings:about"),
    copyDiagnostics: () => ipcRenderer.invoke("settings:copy-diagnostics"),
    projects: () => ipcRenderer.invoke("settings:projects"),
    setProject: (path, key, value) => ipcRenderer.invoke("settings:set-project", { path, key, value }),
    devOps: {
      account: () => ipcRenderer.invoke("devops:account"),
      signIn: (signIn) => ipcRenderer.invoke("devops:sign-in", signIn),
      signOut: () => ipcRenderer.invoke("devops:sign-out"),
    },
  },
};
electron.contextBridge.exposeInMainWorld("kladler", bridge);

// No port means main refused; the page then counts a failed connect and tries again.
ipcRenderer.on("session:port", (e) => {
  const [port] = e.ports;
  // To this page's origin only: vc's screens run in frames on other loopback ports.
  if (port) window.postMessage({ type: "kladler:session-port", port }, location.origin, [port]);
  else window.postMessage({ type: "kladler:session-port", port: null }, location.origin);
});

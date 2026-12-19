import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Agent,
  AuthError,
  buildSdkEnv,
  historyMessages,
  type LaunchSpec,
  listHistory,
  loadToken,
  rewindPoint,
  searchHistory,
  sessionCwd,
  storedMessages,
} from "@kladler/core";
import { type PoolHostMsg, poolMainMsgOf } from "@kladler/core/protocol";
import {
  type Asker,
  type EffortLevel,
  PERMISSION_MODES,
  type SessionSettings,
  type VcPermissionMode,
} from "../../shared/protocol.js";
import { AskerIndex } from "../agent/askers.js";
import { compactHold, hasPluginCommands } from "../agent/hooks.js";
import { repoRoot } from "../decisions/decision-record.js";
import { vcFeature } from "../feature.js";
import { connectHostPort, type HostPort, rememberedTrustOf, type TabPort } from "../host-port.js";
import { newSecret } from "../http/auth.js";
import { AppServer } from "../http/http.js";
import type { CompareBrowser, ShootFn } from "../screens/browser.js";
import type { DrawingShape } from "../screens/drawings.js";
import { screenCounts } from "../screens/screen-log.js";
import { Hub } from "../session/hub.js";
import {
  type ContinueTarget,
  continueTarget,
  markHandedOver,
  readLastSession,
  resumeLine,
  resumeTarget,
  writeLastSession,
} from "../session/last-session.js";
import { SessionFiles } from "../session/session-files.js";
import { SessionRunner } from "../session/session-runner.js";
import { artifactRoots } from "../util/artifact-base.js";
import { gitCommonDir, headSha } from "../util/git.js";
import { missingBuild, originAppUrlOf, parseArgs, readBrief, returnTargetOf, USAGE, UsageError } from "./args.js";
import {
  currentSessionContext,
  IdleWatch,
  installStopHandlers,
  runInSessionContext,
  type SessionContext,
} from "./lifecycle.js";
import { lockFork } from "./lock.js";
import { openAppLink } from "./open.js";

type CloseableTabPort = TabPort & { close?: () => void };

function invokeInContext(ctx: SessionContext | undefined, fn: () => void): void {
  if (!ctx) {
    fn();
    return;
  }
  runInSessionContext(ctx, () => {
    try {
      fn();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      if (!ctx.onError?.(error)) throw err;
    }
  });
}

/**
 * Wraps a `HostPort` so every transferred `TabPort` is tracked and closed when the session ends or stops,
 * late tabs arriving after teardown are closed immediately instead of leaking inside the shared pool, and
 * port callbacks stay bound to the session's async context and error boundary.
 */
function trackTabPorts(raw: HostPort, ctx?: SessionContext): { host: HostPort; closeTabs: () => void } {
  const openTabs = new Set<CloseableTabPort>();
  let closed = false;
  const closeOne = (tab: CloseableTabPort) => {
    if (!openTabs.delete(tab)) return;
    tab.close?.();
  };
  const wrapTab = (tab: CloseableTabPort): CloseableTabPort => {
    openTabs.add(tab);
    let closeListener: (() => void) | null = null;
    let listening = false;
    const onClosed = () => {
      openTabs.delete(tab);
      invokeInContext(ctx, () => closeListener?.());
    };
    const ensureCloseListener = () => {
      if (listening) return;
      listening = true;
      tab.on("close", onClosed);
    };
    return {
      postMessage: (text) => tab.postMessage(text),
      on: ((event: "message" | "close", fn: (...args: unknown[]) => void) => {
        if (event === "close") {
          closeListener = fn as () => void;
          ensureCloseListener();
          return;
        }
        return tab.on("message", (e) => invokeInContext(ctx, () => (fn as (ev: { data: unknown }) => void)(e)));
      }) as TabPort["on"],
      start: () => {
        ensureCloseListener();
        tab.start();
      },
      close: () => closeOne(tab),
    };
  };
  const host: HostPort = {
    postMessage: (msg) => raw.postMessage(msg),
    on: (event, fn) =>
      raw.on(event, (e) => {
        if (!e.ports?.length) {
          invokeInContext(ctx, () => fn(e));
          return;
        }
        if (closed) {
          for (const tab of e.ports as CloseableTabPort[]) tab.close?.();
          return;
        }
        const wrapped = { data: e.data, ports: (e.ports as CloseableTabPort[]).map(wrapTab) };
        invokeInContext(ctx, () => fn(wrapped));
      }),
    ...(raw.start ? { start: () => raw.start?.() } : {}),
    ...(raw.close ? { close: () => raw.close?.() } : {}),
  };
  const closeTabs = () => {
    closed = true;
    for (const tab of [...openTabs]) closeOne(tab);
  };
  return { host, closeTabs };
}

/** Project root: the nearest folder above this file with a package.json (works from src and dist). */
export function projectRoot(from = dirname(fileURLToPath(import.meta.url))): string {
  let dir = from;
  while (!existsSync(join(dir, "package.json"))) {
    const up = dirname(dir);
    if (up === dir) throw new Error("package.json not found above " + from);
    dir = up;
  }
  return dir;
}

/**
 * `<artifact-dir>` per the artifact protocol: `${AGENT_ARTIFACTS_DIR:-~/.cache/agent-artifacts}/<repo>/`.
 * `<repo>` is the parent folder of the git common dir, so a linked worktree shares its main repo's folder.
 */
export function artifactRoot(cwd: string, env = process.env): string {
  if (env.VC_ARTIFACT_DIR) return env.VC_ARTIFACT_DIR;
  const common = gitCommonDir(cwd);
  // Not a git repo: use the folder name.
  const repo = common ? basename(dirname(common)) : basename(cwd);
  return join(env.AGENT_ARTIFACTS_DIR || join(homedir(), ".cache", "agent-artifacts"), repo);
}

export function claudePath(env = process.env): string {
  if (env.VC_CLAUDE) return env.VC_CLAUDE;
  const local = join(homedir(), ".local", "bin", "claude");
  return existsSync(local) ? local : "claude";
}

export type SessionRunOpts = {
  argv: string[];
  cwd: string;
  pageOrigin: string;
  liveKey: string;
  trustedEnv?: string | undefined;
  host: HostPort;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
  /** Loopback ports reserved across the shared pool (sibling sessions' screen/live ports); never proxied or compared. */
  reservedPorts?: () => number[];
  /** Reports this session's bound loopback ports once listening, and `[]` on teardown. */
  onPortsChanged?: (ports: readonly number[]) => void;
  installProcessHandlers?: boolean;
  signal?: AbortSignal;
  onStopReady?: (stop: (reason: string, exitCode?: number) => void) => void;
  onExit: (code: number) => void;
};

/** Runs one vc session host over `opts.host`, reporting exit through `opts.onExit` instead of killing the process. */
export function runSession(opts: SessionRunOpts): Promise<void> {
  const errOut = opts.stderr ?? ((s: string) => process.stderr.write(s));
  const parentCtx = currentSessionContext();
  const sessionCtx: SessionContext = { stderr: errOut, ...(parentCtx?.onError ? { onError: parentCtx.onError } : {}) };
  return runInSessionContext(sessionCtx, () => runSessionInner(opts, sessionCtx, errOut));
}

type PreparedRun = {
  args: ReturnType<typeof parseArgs>;
  root: string;
  token: string;
  brief: string | null;
  cwd: string;
  cont: ContinueTarget | null;
};

function prepareSessionRun(
  opts: SessionRunOpts,
  out: (text: string) => void,
  errOut: (text: string) => void,
): { exit: number } | { ok: PreparedRun } {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(opts.argv);
  } catch (e) {
    if (e instanceof UsageError) {
      errOut(`vc: ${e.message}\n\n${USAGE}\n`);
      return { exit: 2 };
    }
    throw e;
  }
  if (args.help) {
    out(`${USAGE}\n`);
    return { exit: 0 };
  }
  const root = projectRoot();
  const missing = missingBuild(root);
  if (missing) {
    errOut(`${missing}\n`);
    return { exit: 1 };
  }
  try {
    const token = loadToken();
    const brief = args.brief ? readBrief(args.brief) : null;
    const cwd = args.fork ? sessionCwd(args.fork) : opts.cwd;
    let cont: ContinueTarget | null = null;
    if (args.continue) cont = continueTarget(readLastSession(artifactRoot(cwd)), cwd, args.force);
    else if (args.resume) cont = resumeTarget(args.resume, readLastSession(artifactRoot(cwd)), cwd);
    return { ok: { args, root, token, brief, cwd, cont } };
  } catch (e) {
    if (e instanceof AuthError || e instanceof UsageError || e instanceof Error) {
      errOut(`vc: ${e.message}\n`);
      return { exit: 1 };
    }
    throw e;
  }
}

function formatHandoverMessage(h: {
  returnTo: ReturnType<typeof returnTargetOf>;
  appUrl?: string | null;
  toOriginal: boolean;
  openedApp: boolean;
  sessionId: string;
  command: string;
}): string {
  if (h.returnTo === "desktop" && h.appUrl) {
    const what = h.toOriginal ? "the original session" : "it";
    const how = h.openedApp ? `Opened ${what} in the Claude app` : `Open ${what} in the Claude app`;
    return `\nHanded over. ${how}:\n  ${h.appUrl}\nor continue in a terminal:\n  ${h.command}\n`;
  }
  if (h.toOriginal) {
    return `\nHanded over. Go back to the session you started vc from (${h.sessionId.slice(0, 8)}); closed it? Run:\n  ${h.command}\n`;
  }
  return `\nHanded over. Continue in your terminal:\n  ${h.command}\n`;
}

function printStartBanner(
  args: ReturnType<typeof parseArgs>,
  backTo: "original" | "copy",
  cont: ContinueTarget | null,
  out: (text: string) => void,
): void {
  if (args.fork) {
    out(
      backTo === "original"
        ? `This app continues session ${args.fork} as a copy; the original is left as it was. ⟲ Back returns to it with a note of what was decided.\n`
        : `This app now continues session ${args.fork} as a fork. Stop using the original terminal session.\n`,
    );
  }
  if (cont) out(cont.note ? `${cont.note}\n` : `Resuming session ${cont.sessionId} in place.\n`);
}

function createLockTracker(): {
  acquire: (rootDir: string, id: string) => () => void;
  releaseAll: () => void;
} {
  const locks = new Set<() => void>();
  const acquire = (rootDir: string, id: string): (() => void) => {
    const release = lockFork(rootDir, id);
    const tracked = () => {
      locks.delete(tracked);
      release();
    };
    locks.add(tracked);
    return tracked;
  };
  const releaseAll = () => {
    for (const release of [...locks]) release();
  };
  return { acquire, releaseAll };
}

function initSessionFiles(
  artifacts: string,
  root: string,
  cleanup: () => void,
): { files: SessionFiles; appendPrompt: string } {
  try {
    const files = new SessionFiles(artifacts, randomUUID());
    const appendPrompt = readFileSync(join(root, "src", "server", "agent", "prompt.md"), "utf8").replaceAll(
      "{{CONTENT_DIR}}",
      files.content,
    );
    return { files, appendPrompt };
  } catch (e) {
    cleanup();
    throw e;
  }
}

function acquireStartLock(
  lockId: string | null,
  artifacts: string,
  acquire: (rootDir: string, id: string) => () => void,
  errOut: (text: string) => void,
): { ok: true; lock: { id: string; release: () => void } | null } | { ok: false } {
  if (!lockId) return { ok: true, lock: null };
  try {
    return { ok: true, lock: { id: lockId, release: acquire(artifacts, lockId) } };
  } catch (e) {
    errOut(`vc: ${(e as Error).message}\n`);
    return { ok: false };
  }
}

async function listenAppServer(
  server: AppServer,
  signal: AbortSignal | undefined,
  cleanup: () => void,
): Promise<boolean> {
  try {
    await server.listen();
  } catch (e) {
    await server.close().catch(() => undefined);
    cleanup();
    throw e;
  }
  if (signal?.aborted) {
    await server.close().catch(() => undefined);
    cleanup();
    return false;
  }
  return true;
}

function closeWithLog(p: Promise<unknown>, label: string, errOut: (text: string) => void): Promise<void> {
  return p.then(
    () => undefined,
    (e: unknown) => {
      errOut(`vc: ${label} close failed: ${e instanceof Error ? e.message : String(e)}\n`);
    },
  );
}

function finishAfterClose(
  pending: Promise<unknown>[],
  boundExit: boolean,
  exitCode: number,
  finish: (code: number) => void,
): void {
  // Standalone mode owns the OS process, so a fallback timer bounds exit; in --pool mode,
  // letting SessionPool's KILL_MS escalate a hung shutdown avoids masking it as exit code 0.
  let timer: ReturnType<typeof setTimeout> | null = null;
  if (boundExit) {
    timer = setTimeout(() => finish(exitCode || 1), 3000);
    timer.unref();
  }
  const done = () => {
    if (timer) clearTimeout(timer);
    finish(exitCode);
  };
  void Promise.all(pending).then(done, done);
}

function resolveStartTargets(
  args: ReturnType<typeof parseArgs>,
  cont: ContinueTarget | null,
): { startFork: string | null; startResume: string | null; initialTrusted: boolean | null } {
  const startFork = args.fork ?? (cont?.fork ? cont.sessionId : null);
  const startResume = cont && !cont.fork ? cont.sessionId : null;
  const initialTrusted = startFork ? true : (cont?.trusted ?? null);
  return { startFork, startResume, initialTrusted };
}

function createHistoryPort(files: SessionFiles): NonNullable<ConstructorParameters<typeof Hub>[0]["history"]> {
  // The History search covers the sessions the panel lists; a newer search stops the one before it.
  let listed: string[] = [];
  let searches = 0;
  return {
    list: async () => {
      const screens = screenCounts([...artifactRoots(), files.root]);
      const sessions = (await listHistory()).map((s) => ({ ...s, screens: screens.get(s.sessionId) ?? 0 }));
      listed = sessions.map((s) => s.sessionId);
      return sessions;
    },
    preview: async (id) => ({ cwd: sessionCwd(id), messages: await historyMessages(id) }),
    search: (query) => {
      const mine = ++searches;
      return searchHistory(query, listed, { stale: () => mine !== searches });
    },
  };
}

async function runSessionInner(
  opts: SessionRunOpts,
  sessionCtx: SessionContext,
  errOut: (text: string) => void,
): Promise<void> {
  const { host, closeTabs } = trackTabPorts(opts.host, sessionCtx);
  const { acquire: acquireLock, releaseAll: releaseLocks } = createLockTracker();
  const cleanup = () => {
    opts.onPortsChanged?.([]);
    closeTabs();
    releaseLocks();
  };
  const onAbort = () => runInSessionContext(sessionCtx, cleanup);
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  const out = opts.stdout ?? ((s: string) => process.stdout.write(s));
  let finished = false;
  const finish = (code: number) => {
    if (finished) return;
    finished = true;
    opts.signal?.removeEventListener("abort", onAbort);
    cleanup();
    opts.onExit(code);
  };

  const prepared = prepareSessionRun(opts, out, errOut);
  if ("exit" in prepared) {
    finish(prepared.exit);
    return;
  }
  const { args, root, token, brief, cwd, cont } = prepared.ok;
  const { pageOrigin, liveKey } = opts;
  const remembered = rememberedTrustOf(opts.trustedEnv);

  /** The session this run starts from: a fork (--fork, or --continue after a hand-over) or an in-place resume. */
  const { startFork, startResume, initialTrusted } = resolveStartTargets(args, cont);

  const artifacts = artifactRoot(cwd);
  /** The session this run starts on is locked: a second vc on it is refused. */
  const locked = acquireStartLock(startFork ?? startResume, artifacts, acquireLock, errOut);
  if (!locked.ok) {
    finish(1);
    return;
  }
  const startLock = locked.lock;
  const { files, appendPrompt } = initSessionFiles(artifacts, root, cleanup);
  /** vc's own plugin: its skills show as /vc:<name> in vc sessions only. Read from src/, like prompt.md. */
  const pluginDir = join(root, "src", "plugin");
  /** The missing-plugin warning prints once per run, not once per session switch. */
  let pluginWarned = false;
  let server: AppServer | null = null;
  const requireServer = (): AppServer => {
    if (!server) throw new Error("server not started");
    return server;
  };
  let stopping = false;
  const reservedPorts = (): number[] => {
    const own = server ? server.ports.filter((p) => p > 0) : [];
    const extra = opts.reservedPorts?.() ?? [];
    return [...new Set([...own, ...extra])];
  };

  /** Which subagent made each vc tool call (D4's inbox tags). */
  const askers = new AskerIndex();
  /** Where ⟲ Back hands over; it stays the same across session switches in this run. */
  const returnTo = returnTargetOf(args.returnTo);
  /** Which session Back hands over when vc runs a copy: the original by default. */
  const backTo = args.backTo ?? "original";
  const originUrl = originAppUrlOf(args.fork);
  /** Headless Chromium for compare_screen and drawing crops, loaded and started on its first use. */
  let browserPromise: Promise<CompareBrowser> | null = null;
  const getBrowser = (): Promise<CompareBrowser> =>
    (browserPromise ??= import("../screens/browser.js").then(
      ({ CompareBrowser, resolveChrome }) =>
        new CompareBrowser(
          () => resolveChrome(process.env),
          () => ({
            reservedOrigins: reservedPorts().map((p) => `http://127.0.0.1:${p}`),
            mockupPrefix: requireServer().capPrefix,
          }),
        ),
    ));
  const shootBrowser: ShootFn = async (url, shootOpts) => (await getBrowser()).shoot(url, shootOpts);
  const hub = new Hub({
    files,
    // `origin`: the session this run's copy came from; a fork from History changes it, a rewind or new session keeps it.
    context: {
      cwd,
      forkOf: startFork,
      sessionId: startResume,
      returnTo,
      origin: startFork,
      ...(startResume ? { resumed: true } : {}),
    },
    backTo,
    originApp: args.fork && originUrl ? { sessionId: args.fork, url: originUrl } : null,
    settings: { mode: args.permissionMode, model: args.model },
    screenUrl: (id) => requireServer().screenUrl(id),
    onClientsChanged: (n) => idle.setClients(n),
    onBusyChanged: (b) => idle.setBusy(b),
    openApp: (url) => openAppLink(url),
    history: createHistoryPort(files),
    onSwitch: (target) => runner.switchTo(target),
    frameCss: () => requireServer().frameCss(),
    // The compare view's notes: drawn boxes cropped as show_screen crops them.
    cropScreen: (file, shapes) => drawings(file, shapes),
    // The compare view's Diff: two of this session's own screens, through compare_screen's browser.
    diffScreens: async (before, after, width) => {
      const { diffScreens } = await import("../screens/screen-diff.js");
      return diffScreens(
        {
          shoot: shootBrowser,
          mockupUrl: (id) => (hub.screens.html(id) === null ? null : requireServer().screenUrl(id)),
        },
        before,
        after,
        width,
      );
    },
    onHandover: (h) => {
      out(formatHandoverMessage(h));
      // Started as a background job, this line reaches the original session when vc exits.
      if (h.handback) out(`${h.handback.message}\n`);
      try {
        if (h.sessionId) markHandedOver(artifactRoot(h.cwd), h.sessionId);
      } catch {
        // the resume line still works; vc --continue would resume in place instead of forking
      }
      setTimeout(() => shutdown("handed over"), 1500);
    },
  });

  const runner = new SessionRunner(
    {
      hub,
      files,
      newAgent,
      lock: (sessionCwdNow, id) => acquireLock(artifactRoot(sessionCwdNow), id),
      artifactRoot: (c) => artifactRoot(c),
      sessionCwd: (id) => sessionCwd(id),
      historyMessages: (id) => historyMessages(id),
      rewindAt: async (t) => rewindPoint(await storedMessages(t.sessionId), t),
      stopping: () => stopping,
      rememberedTrust: (c) => remembered.get(c) ?? null,
      rememberTrust: (c, fingerprint) => {
        remembered.set(c, fingerprint);
        host.postMessage({ type: "trust", cwd: c, fingerprint });
      },
    },
    startLock,
  );

  /** Printed once per session when Claude Code or vc stops, so the session can be picked up again. */
  const printed = new Set<string>();
  const printResume = (sessionId: string | null, sessionCwdNow: string) => {
    if (!sessionId || printed.has(sessionId)) return;
    printed.add(sessionId);
    out(resumeLine(sessionId, sessionCwdNow));
  };

  const shutdown = (reason: string, exitCode = 0) => {
    if (stopping) return;
    stopping = true;
    errOut(`vc: stopping (${reason})\n`);
    // After Back to CLI the hand-over message already printed the command.
    if (reason !== "handed over") printResume(runner.agent?.sessionId ?? hub.context.sessionId, hub.context.cwd);
    runner.agent?.close();
    const closingBrowser =
      browserPromise !== null
        ? closeWithLog(
            browserPromise.then((b) => b.close()),
            "browser",
            errOut,
          )
        : Promise.resolve();
    hub.stop(true);
    opts.onPortsChanged?.([]);
    closeTabs();
    idle.stop();
    runner.release();
    releaseLocks();
    const closingServer = server ? closeWithLog(server.close(), "server", errOut) : Promise.resolve();
    finishAfterClose([closingServer, closingBrowser], opts.installProcessHandlers === true, exitCode, finish);
  };
  const idle = new IdleWatch(() => shutdown("idle for 4 hours"));
  /** Origins the user allowed compare_screen to screenshot in this run. */
  const approvedOrigins = new Set<string>();
  const compare = async (input: unknown, asker?: Asker) => {
    const [{ compareScreen }, { codeSince }] = await Promise.all([
      import("../screens/compare.js"),
      import("../screens/compare-code.js"),
    ]);
    return compareScreen(
      {
        broker: hub.screens,
        contracts: hub.contracts,
        files,
        shoot: shootBrowser,
        mockupUrl: (id) => requireServer().screenUrl(id),
        reservedPorts,
        approvedOrigins,
        askOrigin: (origin) => hub.cards.confirm("Compare: screenshot a local page", origin),
        head: () => headSha(hub.context.cwd),
        code: async (base) => codeSince(await repoRoot(hub.context.cwd), base),
      },
      input,
      asker,
    );
  };
  /** Crops the boxes a user drew on a screen, for show_screen. */
  const drawings = async (file: string, shapes: DrawingShape[]) => {
    const { cropDrawings } = await import("../screens/drawings.js");
    const url = (f: string) => {
      const id = hub.screens.idOf(f);
      return id && hub.screens.html(id) !== null ? requireServer().screenUrl(id) : null;
    };
    return cropDrawings({ shoot: shootBrowser, screenUrl: url, dir: files.dir }, file, shapes);
  };
  if (opts.installProcessHandlers) installStopHandlers(process, shutdown);

  server = new AppServer({
    hub,
    screenCap: newSecret(),
    runtimeDist: join(root, "dist", "runtime"),
    pageOrigin,
    liveKey,
    reservedPorts,
  });
  if (!(await listenAppServer(server, opts.signal, cleanup))) return;
  opts.onPortsChanged?.(server.ports);
  out(`Visual Companion: screens on ${server.screenOrigin}\n`);
  // The session's first automatic compact in a plan is held once (HO4d); main says when the session runs a plan.
  const hold = compactHold((signal) => hub.cards.askCompact(signal));
  connectHostPort(hub, host, hold.plan);
  opts.onStopReady?.(shutdown);
  hub.live.configure({
    proxy: server.live,
    reservedPorts,
    askOrigin: (origin) => hub.cards.confirm("Live: show a local app in the pane", origin),
    askRoute: (origin) => hub.cards.confirm("Live: let the app in the pane call another local server", origin),
    // Drawn areas on the live app, cut from a shot of the page through compare_screen's browser.
    crop: async (url, shapes) => {
      const { cropDrawings } = await import("../screens/drawings.js");
      return cropDrawings(
        { shoot: shootBrowser, screenUrl: (u) => u, dir: files.dir, kind: "page", stem: "live" },
        url,
        shapes,
      );
    },
  });
  printStartBanner(args, backTo, cont, out);

  try {
    await runner.start({ cwd, forkOf: startFork, resumeId: startResume, trusted: initialTrusted, brief });
  } catch (e) {
    errOut(`vc: ${(e as Error).stack ?? e}\n`);
    shutdown("start failed", 1);
  }

  /** The agent for one session; its callbacks act only while `live()` (the runner bumps a generation on every switch). */
  async function newAgent(target: LaunchSpec, effectiveTrust: boolean, live: () => boolean): Promise<Agent> {
    // The switcher's values carry into every new session: a rewind, fork or resume keeps them.
    const settings = launchSettings(hub.sessionSettings(), args.permissionMode);
    // Another Claude Code session gets its own first automatic compact to hold.
    hold.reset();
    const a: Agent = new Agent(
      {
        claudePath: claudePath(),
        env: buildSdkEnv(process.env, token),
        cwd: target.cwd,
        forkOf: target.forkOf,
        resume: target.resume ?? null,
        resumeAt: target.resumeAt ?? null,
        trusted: target.trusted,
        permissionMode: settings.permissionMode,
        model: settings.model,
        effort: settings.effort,
        // A new feature per session: an MCP server instance stays bound to the transport it first connected to.
        feature: await vcFeature({
          hub,
          files,
          askers,
          compare,
          drawings,
          prompt: appendPrompt,
          pluginDir,
          cwd: target.cwd,
          live,
          phaseDone: () => host.postMessage({ type: "phase-done" }),
          beforeCompact: hold.before,
          afterCompact: hold.after,
        }),
        // canUseTool is the second source of who made a call (D0); the stream is the first.
        canUseTool: (tool, input, o) => {
          if (o.agentID) askers.record(o.toolUseID, o.agentID);
          return hub.cards.canUseTool(tool, input, o);
        },
        threadId: hub.threadId,
      },
      {
        onReady: () => {
          if (!live()) return;
          hub.setAuth("subscription");
          hub.attachAgent(a);
          if (target.brief) hub.submit(target.brief);
        },
        onChunk: (chunk) => live() && hub.onAgentChunk(chunk),
        onSessionId: (sessionId) => {
          if (!live()) return;
          hub.setContext({ sessionId });
          try {
            writeLastSession(artifactRoot(target.cwd), {
              sessionId,
              cwd: target.cwd,
              trusted: effectiveTrust,
              handedOver: false,
              at: Date.now(),
            });
          } catch (e) {
            errOut(`vc: could not save the session for --continue: ${(e as Error).message}\n`);
          }
        },
        onAuthFailed: (e) => {
          if (!live()) return;
          hub.setAuth("failed", e.message);
          hub.notice(e.message);
          errOut(`vc: ${e.message}\n`);
        },
        onBusy: (b) => live() && hub.setBusy(b),
        onUsage: (u) => live() && hub.updateUsage(u),
        onSubagent: (s) => live() && hub.updateSubagent(s),
        onSubagentCall: (call, task) => askers.record(call, task),
        onCommands: (c) => {
          if (!live()) return;
          hub.setCommands(c);
          if (!pluginWarned && !hasPluginCommands(c)) {
            pluginWarned = true;
            errOut(
              `vc: the bundled plugin did not load (no /vc: commands); /vc:redesign is missing. Plugin folder: ${pluginDir}\n`,
            );
          }
        },
        onExit: (e) => {
          if (!live()) return;
          hub.notice(e ? `Claude Code stopped: ${e.message}` : "Claude Code stopped.");
          hub.stop();
          // Back closes Claude Code first; the hand-over message already names the command.
          if (hub.isHandingOver) return;
          printResume(a.sessionId ?? hub.context.sessionId, target.cwd);
        },
      },
    );
    return a;
  }
}

/** The agent options for the switcher's values in effect; a mode vc does not offer falls back to the flag. */
export function launchSettings(
  s: SessionSettings,
  flagMode: VcPermissionMode | null,
): { permissionMode: VcPermissionMode | null; model: string | null; effort: EffortLevel | null } {
  const mode = (PERMISSION_MODES as readonly string[]).includes(s.mode ?? "") ? (s.mode as VcPermissionMode) : flagMode;
  return { permissionMode: mode, model: s.model, effort: s.effort };
}

/** Runs one standalone session inside a dedicated Electron `utilityProcess`. */
async function main(): Promise<void> {
  // Run by Klådler in a utilityProcess: its main process follows the cards over the parent port (plan 0d2), and its
  // window, whose origin may frame screens and Live, reaches the session over a port of its own (plan 0d3).
  const parentPort = (process as { parentPort?: HostPort }).parentPort;
  const { KLADLER_PAGE_ORIGIN: pageOrigin, KLADLER_LIVE_KEY: liveKey, KLADLER_TRUSTED: trustedEnv } = process.env;
  if (!parentPort || !pageOrigin || !liveKey) {
    process.stderr.write(
      "vc: the session host runs only inside Klådler. Start Klådler at the repository root: npm start -- --dir <folder>\n",
    );
    process.exit(1);
  }
  // Claude Code and the commands it runs inherit this environment: the key stays in vc.
  delete process.env.KLADLER_LIVE_KEY;
  delete process.env.KLADLER_TRUSTED;
  await runSession({
    argv: process.argv.slice(2),
    cwd: process.cwd(),
    pageOrigin,
    liveKey,
    trustedEnv,
    host: parentPort,
    installProcessHandlers: true,
    onExit: (code) => process.exit(process.exitCode ?? code),
  });
}

export type PoolParentPort = {
  postMessage(msg: PoolHostMsg): void;
  on(event: "message", fn: (e: { data: unknown; ports?: HostPort[] }) => void): unknown;
};

type PoolEntry = {
  stop: ((reason: string, exitCode?: number) => void) | null;
  stopped: boolean;
  stopCode: number;
  ports: number[];
  requestStop: (reason: string, exitCode?: number) => void;
  forceTimeout: () => void;
};

/**
 * How long `runPool` waits for a session's `shutdown` after `stop` before force-cleaning its ports and reporting a
 * non-zero exit. Strictly greater than `SessionPool`'s `KILL_MS` (5 s) so main's escalation fires first instead of
 * being masked by a premature pool exit, while still reaping a hung session when siblings keep the pool alive.
 */
export const POOL_STOP_MS = 6_000;

export type PoolRuntime = {
  pageOrigin: string;
  liveKey: string;
  runSession?: (opts: SessionRunOpts) => Promise<void>;
  onDrainExit: (code?: number) => void;
};

/**
 * Wires a `--pool` parent port to multiplex sessions inside one host process (decision 0030, 0031).
 * Returns `drain` so signal handlers can stop every active session before exiting.
 */
export function attachPoolPort(parentPort: PoolParentPort, runtime: PoolRuntime): (reason: string) => void {
  const startSession = runtime.runSession ?? runSession;
  const active = new Map<string, PoolEntry>();
  const allPoolPorts = (): number[] => {
    const ports: number[] = [];
    for (const entry of active.values()) ports.push(...entry.ports);
    return ports;
  };
  let draining = false;
  let drainCode = 0;
  let exited = false;
  let drainTimer: ReturnType<typeof setTimeout> | null = null;
  const exitPool = (code: number) => {
    if (exited) return;
    exited = true;
    if (drainTimer) clearTimeout(drainTimer);
    drainTimer = null;
    runtime.onDrainExit(code);
  };
  const finishPoolIfDrained = () => {
    if (draining && active.size === 0) exitPool(drainCode);
  };

  parentPort.on("message", (e) => {
    const msg = poolMainMsgOf(e.data);
    if (!msg) return;
    if (msg.type === "stop") {
      active.get(msg.id)?.requestStop("stopped");
      return;
    }
    const id = msg.id;
    const port = e.ports?.[0];
    if (!port) {
      parentPort.postMessage({ type: "log", id, stream: "stderr", text: "vc: spawn missing session port\n" });
      parentPort.postMessage({ type: "exit", id, code: 1 });
      return;
    }
    const abort = new AbortController();
    let closed = false;
    let stopTimer: ReturnType<typeof setTimeout> | null = null;
    const sendStdout = (text: string) => {
      if (!closed) parentPort.postMessage({ type: "log", id, stream: "stdout", text });
    };
    const sendStderr = (text: string) => {
      if (closed) {
        process.stderr.write(`[session ${id}] ${text}`);
        return;
      }
      parentPort.postMessage({ type: "log", id, stream: "stderr", text });
    };
    const done = (code: number) => {
      if (closed) return;
      closed = true;
      if (stopTimer) clearTimeout(stopTimer);
      stopTimer = null;
      entry.ports = [];
      active.delete(id);
      tracked.closeTabs();
      port.close?.();
      parentPort.postMessage({ type: "exit", id, code: entry.stopCode || code });
      finishPoolIfDrained();
    };
    const forceTimeout = () => {
      if (closed) return;
      if (draining) drainCode = 1;
      runInSessionContext(ctx, () => abort.abort());
      sendStderr("vc: session timed out while stopping\n");
      done(1);
    };
    const invokeStop = (stop: (reason: string, exitCode?: number) => void, reason: string, exitCode = 0) => {
      try {
        runInSessionContext(ctx, () => stop(reason, exitCode));
      } catch (err) {
        sendStderr(`vc: ${(err as Error).stack ?? err}\n`);
        done(1);
      }
    };
    const requestStop = (reason: string, exitCode = 0) => {
      if (exitCode !== 0 && entry.stopCode === 0) entry.stopCode = exitCode;
      if (entry.stopped) return;
      entry.stopped = true;
      // Past KILL_MS: if siblings kept this pool alive after a hung stop, tear down ports/locks and report non-zero.
      stopTimer = setTimeout(forceTimeout, POOL_STOP_MS);
      stopTimer.unref();
      if (entry.stop) invokeStop(entry.stop, reason, exitCode);
    };
    // Isolates any exception attributable to this session so sibling sessions in the pool stay alive.
    const onSessionError = (err: Error): boolean => {
      if (closed) {
        process.stderr.write(`vc: session ${id} error after exit: ${err.stack ?? err}\n`);
        return true;
      }
      sendStderr(`vc: ${err.stack ?? err}\n`);
      if (entry.stop) {
        requestStop(`crash: ${err.message}`, 1);
      } else {
        entry.stopped = true;
        entry.stopCode = 1;
        runInSessionContext(ctx, () => abort.abort());
        done(1);
      }
      return true;
    };
    const ctx: SessionContext = { stderr: sendStderr, onError: onSessionError };
    const tracked = trackTabPorts(port, ctx);
    const entry: PoolEntry = { stop: null, stopped: false, stopCode: 0, ports: [], requestStop, forceTimeout };
    active.set(id, entry);
    port.start?.();
    void runInSessionContext(ctx, () => {
      try {
        return Promise.resolve(
          startSession({
            argv: msg.args,
            cwd: msg.cwd,
            pageOrigin: runtime.pageOrigin,
            liveKey: runtime.liveKey,
            trustedEnv: msg.trusted || undefined,
            host: tracked.host,
            stdout: sendStdout,
            stderr: sendStderr,
            reservedPorts: allPoolPorts,
            onPortsChanged: (ports) => {
              entry.ports = ports.filter((p) => p > 0);
            },
            installProcessHandlers: false,
            signal: abort.signal,
            onStopReady: (stop) => {
              entry.stop = stop;
              if (entry.stopped && !closed) invokeStop(stop, "stopped", entry.stopCode);
            },
            onExit: done,
          }),
        );
      } catch (err) {
        return Promise.reject(err);
      }
    }).catch((err) => {
      sendStderr(`vc: ${(err as Error).stack ?? err}\n`);
      done(1);
    });
  });

  return (reason) => {
    if (draining) return;
    draining = true;
    drainTimer = setTimeout(() => {
      drainCode = 1;
      for (const entry of [...active.values()]) entry.forceTimeout();
      exitPool(1);
    }, POOL_STOP_MS);
    drainTimer.unref();
    for (const entry of active.values()) entry.requestStop(reason);
    finishPoolIfDrained();
  };
}

/**
 * Shared utilityProcess entrypoint (`--pool`): hosts every Klådler session on its own transferred `MessagePort`
 * while sharing one Node/V8 runtime across sessions (decision 0030).
 */
export function runPool(): void {
  const parentPort = (process as { parentPort?: PoolParentPort }).parentPort;
  const { KLADLER_PAGE_ORIGIN: pageOrigin, KLADLER_LIVE_KEY: liveKey } = process.env;
  if (!parentPort || !pageOrigin || !liveKey) {
    process.stderr.write("vc: the session pool runs only inside Klådler.\n");
    process.exit(1);
  }
  const missing = missingBuild(projectRoot());
  if (missing) {
    process.stderr.write(`${missing}\n`);
    process.exit(1);
  }
  delete process.env.KLADLER_LIVE_KEY;
  delete process.env.KLADLER_TRUSTED;

  const drain = attachPoolPort(parentPort, {
    pageOrigin,
    liveKey,
    onDrainExit: (code = 0) => process.exit(process.exitCode ?? code),
  });
  installStopHandlers(process, drain);
}

/** Entry for the session host (`host.ts`), which Klådler forks. */
export function run(): void {
  main().catch((e) => {
    process.stderr.write(`vc: ${(e as Error).stack ?? e}\n`);
    process.exit(1);
  });
}

export { main };

// The page of each session's app: a view of its own over the window, sealed off from it. It has its own session and
// storage, no preload and no permissions, and reaches the network only through `PaneProxy`. It goes to addresses on this
// computer alone; what a page there loads can come from anywhere, as in a browser. The Electron parts come in through
// `AppPagesDeps`. `tests/smoke/app-pane.smoke.test.ts` tries the ways out in the built app.

import type {
  Input,
  KeyboardInputEvent,
  Session,
  WebContents,
  WebContentsView,
  WebContentsViewConstructorOptions,
} from "electron";
import { type AppPage, type AppPlace, type AppScreen, NEW_PAGE } from "../../shared/app-pane.js";
import { isLocalHost } from "./local-host.js";
import { command } from "./page-hands.js";
import { NOTHING_ANSWERS, PaneProxy, PROXY_HOST } from "./pane-proxy.js";

/** The pane's session, kept between launches so you stay signed in to your own app. */
export const PANE_PARTITION = "persist:app-pane";

/** The address the user or Claude asks for. `localhost:5173` needs no `http://`. Throws for one that isn't local. */
export function localAddress(said: string): string {
  const text = said.trim();
  const url = URL.parse(/^[a-z]+:\/\//i.test(text) ? text : `http://${text}`);
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error(`"${text}" is no address.`);
  if (!isLocalHost(url.hostname)) {
    throw new Error(`The app pane opens only addresses on this computer, such as localhost:3000, and not ${url.host}.`);
  }
  return url.href;
}

const isLocal = (address: string): boolean => {
  const url = URL.parse(address);
  return url !== null && /^https?:$/.test(url.protocol) && isLocalHost(url.hostname);
};

/** Keys with ⌘ or Ctrl that go on as they are: the page edits text with some, and the system's menu has the others. */
const NOT_THE_WINDOWS = new Set(["a", "c", "v", "x", "y", "z", "m", "q", "w"]);

/** What Electron calls a modifier in a menu's key, as the key that is held. `CommandOrControl` goes by the platform. */
const HELD: Record<string, string> = {
  command: "meta",
  cmd: "meta",
  super: "meta",
  meta: "meta",
  control: "control",
  ctrl: "control",
  alt: "alt",
  option: "alt",
};

/**
 * A menu's key as the keys held for it here, in one order, to compare with a press. Electron writes a role's key
 * its own way (`Alt+Command+I`, `Shift+CmdOrCtrl+R`), so the names can't be compared as they stand.
 */
function heldFor(menuKey: string, platform: NodeJS.Platform): string {
  const main = platform === "darwin" ? "meta" : "control";
  return menuKey
    .toLowerCase()
    .split("+")
    .map((part) => (part === "commandorcontrol" || part === "cmdorctrl" ? main : (HELD[part] ?? part)))
    .sort()
    .join("+");
}

/**
 * The key press to give MoonVane's window in place of the page, or null for one that isn't the window's. The
 * app's menu gets its own keys (`menuKeys`) only when nothing here takes them.
 */
export function windowKey(
  input: Input,
  platform: NodeJS.Platform,
  menuKeys: readonly string[],
): KeyboardInputEvent | null {
  const main = platform === "darwin" ? input.meta : input.control;
  // With ⌥, a Mac types another letter than the one on the key.
  const key = (input.alt && /^(?:Key|Digit)(.)$/.exec(input.code)?.[1]) || input.key;
  if (input.type !== "keyDown" || !main || key.length !== 1 || NOT_THE_WINDOWS.has(key.toLowerCase())) return null;
  // Every modifier held goes along: ⌃⌘F without its ⌃ would be another key, the window's Find.
  const modifiers = (["meta", "control", "shift", "alt"] as const).filter((held) => input[held]);
  const asked = [...modifiers, key.toLowerCase()].sort().join("+");
  if (menuKeys.some((its) => heldFor(its, platform) === asked)) return null;
  return { type: "keyDown", keyCode: key, modifiers };
}

/** How much of the console, and of the requests, is kept: the newest. */
const MOST_KEPT = 200;
const MOST_CHARS = 1_000;
/** How long the pane says what Claude did, unless it does something else. */
const ACT_MS = 2_000;
/** The size of a page that hasn't had a place in the window yet. */
const UNSEEN = { width: 1_280, height: 800 };

/** Chromium's word for a load that was cut off. */
const ABORTED = -3;

const whereIs = (contents: WebContents): Pick<AppPage, "url" | "back"> => ({
  url: contents.getURL(),
  back: contents.navigationHistory.canGoBack(),
});

/** The window the views lie over. */
interface Over {
  isDestroyed(): boolean;
  contentView: { addChildView(view: WebContentsView): void; removeChildView(view: WebContentsView): void };
  webContents: Pick<WebContents, "focus" | "sendInputEvent" | "getZoomFactor">;
}

export interface AppPagesDeps {
  session: Session;
  createView: (options: WebContentsViewConstructorOptions) => WebContentsView;
  window: () => Over | null;
  platform: NodeJS.Platform;
  /** The keys in the app's menu. */
  menuKeys: () => string[];
  /** A session's page changed; null once it is closed. */
  onPage: (session: string, page: AppPage | null) => void;
  log: { warn: (text: string) => void };
}

/** A message in the console, or a request, with its number in the order they came. */
interface Said {
  number: number;
  level: string;
  text: string;
}

interface Open {
  view: WebContentsView;
  page: AppPage;
  /** Its width in the window, which its screen is drawn in; null before it has had a place. */
  width: number | null;
  /** The size it is laid out in now, to tell it only what changed. */
  laidOut: string;
  console: Said[];
  requests: Said[];
  /** The number of the newest of both. */
  newest: number;
  acted: NodeJS.Timeout | undefined;
}

function keep(its: Open, list: Said[], level: string, text: string): Said[] {
  its.newest += 1;
  return [...list, { number: its.newest, level, text }].slice(-MOST_KEPT);
}

export class AppPages {
  private readonly open = new Map<string, Open>();
  private readonly proxy = new PaneProxy();
  private ready: Promise<void> | null = null;

  constructor(private readonly deps: AppPagesDeps) {}

  /** Answers Electron's `login`: the password of the pane's proxy, and of nothing else. */
  readonly onLogin = (
    event: { preventDefault(): void },
    _contents: unknown,
    _details: unknown,
    { isProxy, host }: { isProxy: boolean; host: string },
    answer: (user?: string, password?: string) => void,
  ): void => {
    if (!isProxy || host !== PROXY_HOST) return;
    event.preventDefault();
    answer(this.proxy.user, this.proxy.password);
  };

  /** The sessions whose page is open. */
  sessions(): string[] {
    return [...this.open.keys()];
  }

  page(session: string): AppPage | null {
    return this.open.get(session)?.page ?? null;
  }

  /** The page itself, for what Claude does with it. */
  contents(session: string): WebContents | null {
    return this.open.get(session)?.view.webContents ?? null;
  }

  /** What the page's console said since it was loaded, a message a line. */
  console(session: string): string[] {
    return (this.open.get(session)?.console ?? []).map(({ level, text }) => `${level}: ${text}`);
  }

  /** The number of the newest thing the page said, to ask `errorsSince` with. */
  newest(session: string): number {
    return this.open.get(session)?.newest ?? 0;
  }

  errorsSince(session: string, number: number): string[] {
    const said = this.open.get(session)?.console ?? [];
    return said.filter((m) => m.level === "error" && m.number > number).map(({ text }) => text);
  }

  /** What the page asked for since it was loaded, a request a line. */
  requests(session: string): string[] {
    return (this.open.get(session)?.requests ?? []).map(({ text }) => text);
  }

  /** Says in the pane what Claude does, for a moment. */
  setAct(session: string, act: string): void {
    const its = this.open.get(session);
    if (!its) return;
    clearTimeout(its.acted);
    its.acted = setTimeout(() => this.set(session, { act: null }), ACT_MS);
    this.set(session, { act });
  }

  /** Lays the page out as on a screen of this size; null to follow its place. */
  setScreen(session: string, screen: AppScreen): void {
    const its = this.open.get(session);
    if (!its) return;
    this.set(session, { screen });
    this.layOut(its);
  }

  /** Goes to an address on this computer in the session's page, which opens if it hasn't. */
  async go(session: string, said: string, by: AppPage["by"] = "you"): Promise<void> {
    const address = localAddress(said);
    this.ready ??= this.seal().catch((err: unknown) => {
      this.ready = null;
      throw err;
    });
    await this.ready;
    const { view } = this.open.get(session) ?? this.create(session, by);
    this.set(session, { url: address, loading: true, failed: null, refused: null });
    // A page that doesn't load says so by `did-fail-load`.
    view.webContents.loadURL(address).catch((err: unknown) => this.deps.log.warn(`the app pane: ${String(err)}`));
  }

  step(session: string, how: "back" | "reload"): void {
    const contents = this.open.get(session)?.view.webContents;
    if (!contents) return;
    this.set(session, { refused: null });
    if (how === "back") contents.navigationHistory.goBack();
    // Past the cache, as after a change to the app.
    else contents.reloadIgnoringCache();
  }

  /** Puts a session's page where the window has room for it, or takes it out of sight with null. */
  place(session: string, place: AppPlace | null): void {
    const its = this.open.get(session);
    const window = this.deps.window();
    if (!its || !window || window.isDestroyed()) return;
    if (!place) {
      its.view.setVisible(false);
      return;
    }
    const zoom = window.webContents.getZoomFactor();
    const px = (n: number) => Math.round(n * zoom);
    its.view.setBounds({ x: px(place.x), y: px(place.y), width: px(place.width), height: px(place.height) });
    its.width = place.width * zoom;
    this.layOut(its);
    its.view.setVisible(true);
  }

  /** Gives the page the keyboard. The window's own keys go on from it (`windowKey`). */
  focus(session: string): void {
    this.open.get(session)?.view.webContents.focus();
  }

  /** A picture of the page as it is, to stand in for the view while something of the window's lies there. */
  async picture(session: string): Promise<string | null> {
    const contents = this.open.get(session)?.view.webContents;
    return contents ? (await contents.capturePage()).toDataURL() : null;
  }

  close(session: string): void {
    const its = this.open.get(session);
    if (!its) return;
    this.open.delete(session);
    clearTimeout(its.acted);
    const window = this.deps.window();
    if (window && !window.isDestroyed()) window.contentView.removeChildView(its.view);
    its.view.webContents.close();
    this.deps.onPage(session, null);
  }

  /** The window's page starts again, and doesn't know yet where the pages go. */
  hideAll(): void {
    for (const { view } of this.open.values()) view.setVisible(false);
  }

  /** What holds for every page, before the first one opens. */
  private async seal(): Promise<void> {
    const { session } = this.deps;
    const port = await this.proxy.start();
    // Addresses on this computer skip a proxy unless told not to, and would then not resolve.
    await session.setProxy({ proxyRules: `http://${PROXY_HOST}:${port}`, proxyBypassRules: "<-loopback>" });
    session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
    session.setPermissionCheckHandler(() => false);
    session.setDevicePermissionHandler(() => false);
    // It would download its dictionaries through the pane.
    session.setSpellCheckerEnabled(false);
    // A server on this computer signs its own certificate. Any other is checked as usual.
    session.setCertificateVerifyProc(({ hostname }, answer) => answer(isLocalHost(hostname) ? 0 : -3));
    session.webRequest.onCompleted(({ webContentsId, method, url, statusCode }) =>
      this.asked(webContentsId, `${statusCode} ${method} ${url}`),
    );
    session.webRequest.onErrorOccurred(({ webContentsId, method, url, error }) =>
      this.asked(webContentsId, `${error} ${method} ${url}`),
    );
    session.on("will-download", (event, item) => {
      event.preventDefault();
      this.deps.log.warn(`the app pane saves no files, and refused ${item.getFilename()}`);
    });
  }

  private asked(contents: number | undefined, line: string): void {
    const its = [...this.open.values()].find(({ view }) => view.webContents.id === contents);
    if (its) its.requests = keep(its, its.requests, "request", line.slice(0, MOST_CHARS));
  }

  private create(session: string, by: AppPage["by"]): Open {
    const view = this.deps.createView({
      webPreferences: {
        session: this.deps.session,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        // Claude uses a page that is out of sight too.
        backgroundThrottling: false,
      },
    });
    view.setVisible(false);
    const its: Open = {
      view,
      page: { ...NEW_PAGE, by },
      ...{ width: null, laidOut: "", console: [], requests: [], newest: 0, acted: undefined },
    };
    this.open.set(session, its);
    this.deps.window()?.contentView.addChildView(view);
    this.guard(session, view.webContents);
    this.follow(session, view.webContents);
    this.listen(session, its);
    this.layOut(its);
    return its;
  }

  /** Keeps a page on this computer, and in its view. */
  private guard(session: string, contents: WebContents): void {
    const keep = (event: { preventDefault(): void }, url: string) => {
      if (isLocal(url)) return;
      event.preventDefault();
      this.set(session, { ...whereIs(contents), refused: url, loading: false });
    };
    contents.on("will-navigate", (event) => keep(event, event.url));
    contents.on("will-redirect", (event) => event.isMainFrame && keep(event, event.url));
    contents.setWindowOpenHandler(({ url }) => {
      // One page is all there is, so what asks for a window or a tab opens in it.
      if (isLocal(url)) void this.go(session, url);
      else this.set(session, { refused: url });
      return { action: "deny" };
    });
    // A page can ask to be kept, and would then hold up the next address.
    contents.on("will-prevent-unload", (event) => event.preventDefault());
    contents.on("before-input-event", (event, input) => {
      const key = windowKey(input, this.deps.platform, this.deps.menuKeys());
      const window = this.deps.window();
      if (!key || !window) return;
      event.preventDefault();
      window.webContents.focus();
      window.webContents.sendInputEvent(key);
    });
  }

  private follow(session: string, contents: WebContents): void {
    contents.on("did-start-loading", () => this.set(session, { loading: true }));
    contents.on("did-stop-loading", () => this.set(session, { loading: false }));
    contents.on("did-navigate", (_event, _url, code) => {
      const failed = code === NOTHING_ANSWERS ? "Nothing answers there." : null;
      this.set(session, { ...whereIs(contents), failed, refused: null });
    });
    contents.on(
      "did-navigate-in-page",
      (_event, _url, isMainFrame) => isMainFrame && this.set(session, whereIs(contents)),
    );
    contents.on("did-fail-load", (_event, code, why, url, isMainFrame) => {
      if (!isMainFrame) return;
      if (code !== ABORTED) this.set(session, { url, loading: false, failed: why });
      // Cut off by the pane, as for a download, and not by another address: the page before is still there.
      else if (!contents.isLoading()) this.set(session, { ...whereIs(contents), loading: false });
    });
    contents.on("render-process-gone", (_event, { reason }) => {
      if (reason !== "clean-exit") this.set(session, { loading: false, failed: `The page stopped (${reason}).` });
    });
  }

  /** Keeps what the page says and asks for, from each load on. */
  private listen(session: string, its: Open): void {
    const { webContents: contents } = its.view;
    let before = 0;
    contents.on("did-start-navigation", ({ isMainFrame, isSameDocument }) => {
      if (isMainFrame && !isSameDocument) before = its.newest;
    });
    // Only once there is another page: a download leaves the one before, with all it said.
    contents.on("did-navigate", () => {
      const isNew = (said: Said) => said.number > before;
      its.console = its.console.filter(isNew);
      its.requests = its.requests.filter(isNew);
      this.set(session, { errors: its.console.filter(({ level }) => level === "error").length });
    });
    contents.on("console-message", ({ level, message, sourceId, lineNumber }) => {
      const at = sourceId ? ` (${sourceId}:${lineNumber})` : "";
      its.console = keep(its, its.console, level, message.slice(0, MOST_CHARS) + at);
      if (level === "error") this.set(session, { errors: its.page.errors + 1 });
    });
  }

  private set(session: string, change: Partial<AppPage>): void {
    const its = this.open.get(session);
    if (!its) return;
    its.page = { ...its.page, ...change };
    this.deps.onPage(session, its.page);
  }

  /** Lays a page out in its screen, drawn at its place's size, or as large as a window while it has had no place. */
  private layOut(its: Open): void {
    const { screen } = its.page;
    const size = screen ?? (its.width === null ? UNSEEN : null);
    const scale = screen && its.width !== null ? its.width / screen.width : 1;
    const wanted = size ? `${size.width}x${size.height}@${scale}` : "";
    if (wanted === its.laidOut) return;
    its.laidOut = wanted;
    const done = size
      ? command(its.view.webContents, "Emulation.setDeviceMetricsOverride", {
          ...size,
          deviceScaleFactor: 0,
          // Lays out as a phone's browser does, by the page's own viewport.
          mobile: size.width < 1000,
          scale,
        })
      : command(its.view.webContents, "Emulation.clearDeviceMetricsOverride");
    done.catch((err: unknown) => this.deps.log.warn(`the app pane's size: ${String(err)}`));
  }
}

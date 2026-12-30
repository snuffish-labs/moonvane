// What Claude's tools for the other apps do (plan CU4). An app is opened once its card is allowed, which the session host
// sees to; from then on each look, click and key goes through `OtherApps`, and so through the guard.

import type { OtherApp, OtherAppCall, OtherAppStep } from "@moonvane/core/protocol";
import type { AppRead, PicturePart } from "../../shared/other-app.js";
import type { AppControl, AppLook, AppPart, FoundApp } from "./app-control.js";
import type { AppGuard } from "./guard.js";
import type { OtherApps } from "./other-apps.js";
import type { Share } from "./shared-window.js";

type Answer = { text: string; picture?: string } | { error: string };
type Call<T extends OtherAppCall["tool"]> = Extract<OtherAppCall, { tool: T }>;

/** How long an app may take to show its window. */
const WINDOW_MS = 10_000;
/** What a click starts, such as a sheet, is there after this. */
const SETTLE_MS = 400;
/** The most of a window Claude gets at once. */
const MOST_CHARS = 25_000;
/** As many looks as App Control goes by. */
const KEPT_LOOKS = 20;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const whyOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

const appLine = ({ id, name, path, running }: FoundApp) =>
  `- ${JSON.stringify(name)}, id ${JSON.stringify(id)}, at ${path}: ${running ? "open" : "not open"}`;

/** `AXPopUpButton` as `pop up button`. */
const roleOf = (role: string) =>
  role
    .replace(/^AX/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();

function partLine(part: AppPart, on: number): string {
  const holds =
    part.value === undefined || part.value === part.name
      ? ""
      : ` holds ${JSON.stringify(part.value)}${part.more ? " and more" : ""}`;
  const name = part.name ? ` ${JSON.stringify(part.name)}` : "";
  const untold = part.untold ? " holds something, not told since it can be a password" : "";
  return `${"  ".repeat(part.depth)}[${on}] ${roleOf(part.role)}${name}${holds}${untold}${part.enabled ? "" : " (disabled)"}`;
}

function inWords(what: string, { look, title, parts, cut }: AppLook): string {
  const all = parts.map(partLine).join("\n");
  const more = cut || all.length > MOST_CHARS ? "\n(There is more than is shown.)" : "";
  return `${what}${title ? ` ${JSON.stringify(title)}` : ""}, look ${look}:\n${all.slice(0, MOST_CHARS) || "(nothing it tells of)"}${more}`;
}

/** What the window says Claude does, after its name. */
function doing(step: OtherAppStep): string {
  switch (step.do) {
    case "click":
      return `clicks ${step.name || "in the window"}`;
    case "fill":
      return `fills in ${step.name || "a field"}`;
    case "type":
      return "types";
    case "press":
      return `presses ${step.key}`;
    case "scroll":
      return "scrolls";
  }
}

/** Where a part is in its window's picture; null for one that isn't in it, such as a menu's. */
function placeOf(look: AppLook, step: OtherAppStep): PicturePart | null {
  const at = "on" in step ? look.parts[step.on]?.at : undefined;
  if (!at) return null;
  const [[left, top, wide, high], [width, height]] = [at, look.size];
  const place = { x: left / width, y: top / height, width: wide / width, height: high / height };
  const inside = place.x >= 0 && place.y >= 0 && place.x + place.width <= 1 && place.y + place.height <= 1;
  return inside ? place : null;
}

/** Which part of the window as it shows a step is about; null for one that isn't in it, such as a menu's. */
function partOf(shown: AppRead | null, look: AppLook, step: OtherAppStep): number | null {
  const its = "on" in step ? look.parts[step.on] : undefined;
  if (!its || !shown || !("on" in step)) return null;
  const same = shown.parts.flatMap(({ role, name }, on) => (role === its.role && name === its.name ? [on] : []));
  // Two parts can have one name. Which it is is sure only while the window holds as much as Claude's look told.
  if (same.length !== 1 && shown.parts.length !== look.parts.length) return null;
  return same.length === 1 ? (same[0] ?? null) : (same.find((on) => on === step.on) ?? null);
}

/** Throws when the picked window isn't surely the one that Claude uses. */
function checkPicked(picked: Share["picked"], used: UsedWindow, name: string): void {
  if (!picked)
    throw new Error(
      `The desktop doesn't say which window you picked, so MoonVane can't be sure that it is ${name}'s. GNOME says it when “Remember this selection” is on.`,
    );
  if (picked.entry !== used.entry) throw new Error(`You picked “${picked.title}”, which isn't ${name}'s.`);
  if (picked.title !== used.title)
    throw new Error(`You picked “${picked.title}”, and Claude uses another of its windows, “${used.title}”.`);
  if (!used.alone)
    throw new Error(
      `${name} has more than one window called “${used.title}”, so MoonVane can't be sure which one you picked.`,
    );
}

/** The live picture, while the window that is shared is the one Claude uses. */
const liveOf = ({ share, window }: Opened) => (share?.window === window ? (share?.picture ?? null) : null);

type See = Parameters<Parameters<OtherApps["use"]>[3]>[1];

interface Opened {
  name: string;
  path: string;
  /** The window as you see it in words, where there are no pictures. */
  shown: AppRead | null;
  /** Which of its windows that is. */
  window: string | null;
  /** The window the user shares a live picture of. */
  share: { window: string; picture: string; end: () => void } | null;
  /** What Claude was told of it, by the look's number. */
  looks: Map<number, AppLook>;
}

type Uses = Pick<
  AppControl,
  "allows" | "askToBeAllowed" | "find" | "start" | "look" | "click" | "fill" | "scroll" | "press" | "type"
>;
/** A window of an app, as the desktop could name it. */
export interface UsedWindow {
  title: string;
  /** The app's entry, such as `org.gnome.Calculator.desktop`. */
  entry: string | null;
  /** No other window of the app has its title. */
  alone: boolean;
}
/** What uses the apps where the system gives no picture of a window: you see its words instead. */
export type HandsByWords = Uses & {
  picture: null;
  read: (path: string) => Promise<AppRead & Pick<AppLook, "window">>;
  window: (path: string, which: string) => Promise<UsedWindow>;
};
/** What sees and uses the apps on this computer. */
type Hands = HandsByWords | (Uses & Pick<AppControl, "picture">);

export class ClaudesOtherApps {
  /** The apps you allowed in each session, by id: each is one place on the disk, since another can take its id. */
  private readonly opened = new Map<string, Map<string, Opened>>();

  constructor(
    private readonly guard: AppGuard,
    private readonly apps: OtherApps,
    private readonly hands: Hands,
    /** Whether the session may use other apps at all: not a coordinator's, and not one that only reads. */
    private readonly may: (session: string) => boolean,
    /** Has the user share a window; null where a picture needs no sharing. */
    private readonly askToShare: (() => Promise<Share | null>) | null,
  ) {}

  /** Does what a tool asked for. Never rejects: Claude reads why it couldn't. */
  async answer(session: string, call: OtherAppCall): Promise<Answer> {
    try {
      if (!this.may(session)) throw new Error("This session can't use other apps.");
      switch (call.tool) {
        case "find_other_app":
          return { text: await this.find(call) };
        case "open_other_app":
          return { text: await this.open(session, call) };
        case "look_at_other_app":
          return await this.look(session, call);
        case "use_other_app":
          return { text: await this.use(session, call) };
      }
    } catch (err) {
      return { error: whyOf(err) };
    }
  }

  /** Lets go of each session that is gone. */
  prune(open: ReadonlySet<string>): void {
    for (const session of [...this.opened.keys()]) {
      if (open.has(session)) continue;
      this.endShares(session);
      this.opened.delete(session);
    }
  }

  /** Ends the live pictures of the session's apps. */
  endShares(session: string): void {
    for (const its of this.opened.get(session)?.values() ?? []) its.share?.end();
  }

  /**
   * Has the user share the window that Claude uses, and shows it live. Rejects when it can't be sure that this is the
   * one they picked: its words show on then.
   */
  async share(session: string): Promise<void> {
    const app = this.apps.of(session)?.app;
    const its = app && this.opened.get(session)?.get(app.id);
    const { hands, askToShare } = this;
    if (!its || hands.picture || !askToShare) throw new Error("No app shows here that you could share.");
    const share = await askToShare();
    if (!share) return;
    try {
      const { window } = its;
      if (window === null) throw new Error("Claude hasn't read a window of it yet.");
      checkPicked(share.picked, await hands.window(its.path, window), its.name);
      const now = { window, picture: "", end: share.end };
      const show = () => this.apps.live(session, app, liveOf(its));
      await share.pictures((picture) => {
        now.picture = picture;
        if (its.share === now) show();
      });
      // Claude can have opened it anew meanwhile, or another app, and you can have closed it.
      const isThere = this.opened.get(session)?.get(app.id) === its && this.apps.of(session)?.app.id === app.id;
      if (!isThere) throw new Error(`${its.name} was closed or opened again meanwhile. Share it once more.`);
      its.share?.end();
      its.share = now;
      const ended = () => {
        if (its.share === now) its.share = null;
        show();
      };
      share.over.addEventListener("abort", ended, { once: true });
      if (share.over.aborted) ended();
      else show();
    } catch (err) {
      share.end();
      throw err;
    }
  }

  private async find({ what }: Call<"find_other_app">): Promise<string> {
    const found = await this.hands.find(what);
    if (found.length === 0) return `There is no app ${JSON.stringify(what)} on this computer.`;
    return found
      .map((app) => [appLine(app), this.refusal(app)].filter((line) => line !== null).join("\n  "))
      .join("\n");
  }

  private refusal(app: FoundApp): string | null {
    // Its id is what it says of itself, and the card shows that.
    if (app.id.toLowerCase().startsWith("com.apple.") && app.signer !== "apple")
      return `${app.name} says it is Apple's, and isn't, so MoonVane doesn't let you use it.`;
    return this.guard.refusal(app);
  }

  private async open(session: string, { id, name, path }: Call<"open_other_app">): Promise<string> {
    const turn = this.guard.turnOf(session);
    const app = await this.theApp(id, name, path);
    await this.permitted();
    turn.throwIfAborted();
    this.guard.allow(session, { id, name });
    const its: Opened = { name, path: app.path, shown: null, window: null, share: null, looks: new Map() };
    this.endShares(session);
    this.opened.set(session, (this.opened.get(session) ?? new Map<string, Opened>()).set(id, its));
    return this.apps.use(session, { id, name }, { act: `opens ${name}` }, async (signal, see) => {
      // Also one that is open: macOS then has it show a window again, as a click in the Dock does. A program can't.
      if (app.path.endsWith(".app") || !app.running) await this.hands.start(app.path);
      const open = `${name} is open, and the user lets you use it in this session.`;
      const shown = await this.firstWindow(its, signal);
      if ("why" in shown) {
        // The window's own reason says more than the menus'.
        const menus = await this.told(its, true).catch(() => Promise.reject(shown.why));
        return `${open} It shows no window.\n\n${inWords("Its menus", menus)}`;
      }
      const unseen = await this.shows(its, see, shown);
      return [open, inWords("Its window", shown), ...unseen].join("\n\n");
    });
  }

  /** The one app that the card described; throws when there is none, or more than one. */
  private async theApp(id: string, name: string, path: string | undefined): Promise<FoundApp> {
    const found = (await this.hands.find(path ?? id)).filter((app) => app.id === id);
    const [app] = found;
    if (!app) throw new Error(`There is no app with the id ${id}${path === undefined ? "" : ` at ${path}`}.`);
    if (found.length > 1)
      throw new Error(`More than one app has this id. Give its path too:\n${found.map(appLine).join("\n")}`);
    if (app.name !== name) throw new Error(`${id} is called ${JSON.stringify(app.name)}, so nothing was opened.`);
    const refusal = this.refusal(app);
    if (refusal) throw new Error(refusal);
    return app;
  }

  /** macOS asks the user by itself, once; the answer counts for App Control from its next start. */
  private async permitted(): Promise<void> {
    const { accessibility, recording } = await this.hands.allows();
    if (accessibility && recording) return;
    await this.hands.askToBeAllowed();
    const missing = [
      ...(accessibility ? [] : ["Accessibility"]),
      ...(recording ? [] : ["Screen & System Audio Recording"]),
    ];
    throw new Error(
      `macOS doesn't let MoonVane use other apps yet. Ask the user to turn on MoonVane App Control under ${missing.join(" and ")} in System Settings › Privacy & Security, and to tell you when it is done. If it looks on there already, that is for an older build of it: the user removes that row with − first. Then open the app again, which has macOS ask again.`,
    );
  }

  /** Or why it shows none in time. */
  private async firstWindow(its: Opened, signal: AbortSignal): Promise<AppLook | { why: unknown }> {
    const until = Date.now() + WINDOW_MS;
    for (;;) {
      signal.throwIfAborted();
      const look = await this.told(its).catch((why: unknown) => ({ why }));
      if (!("why" in look) || Date.now() >= until) return look;
      await wait(SETTLE_MS);
    }
  }

  private async told(its: Opened, menus = false): Promise<AppLook> {
    const look = await this.hands.look(its.path, menus);
    its.looks.set(look.look, look);
    its.looks.delete(look.look - KEPT_LOOKS);
    return look;
  }

  /**
   * Shows you the window as it is, in words by `read` where there are no pictures. What Claude reads goes on without it;
   * the answer is what to tell Claude then.
   */
  private async shows(its: Opened, see: See, read?: AppRead & Pick<AppLook, "window">): Promise<string[]> {
    try {
      if (this.hands.picture) see({ picture: await this.hands.picture(its.path) });
      else {
        const { window = null, title, parts, cut } = read ?? (await this.hands.read(its.path));
        its.shown = { title, parts, cut };
        its.window = window;
        see({ read: its.shown, live: liveOf(its) });
      }
      return [];
    } catch (err) {
      return [`The user doesn't see the window now: ${whyOf(err)}`];
    }
  }

  private openedIn(session: string, { id, name }: OtherApp): Opened {
    const its = this.opened.get(session)?.get(id);
    if (!its) throw new Error(`Open ${name} with open_other_app first: that asks the user.`);
    // The card for a click says the name.
    if (its.name !== name) throw new Error(`${id} is called ${JSON.stringify(its.name)}, so nothing was done.`);
    return its;
  }

  private async look(session: string, { id, name, show }: Call<"look_at_other_app">): Promise<Answer> {
    const its = this.openedIn(session, { id, name });
    return this.apps.use(session, { id, name }, { act: `looks at ${name}` }, async (_signal, see) => {
      const parts: string[] = [];
      if (show.includes("menus")) parts.push(inWords("Its menus", await this.told(its, true)));
      const read = show.includes("window") ? await this.told(its) : undefined;
      if (read) parts.push(inWords("Its window", read));
      const asked = show.includes("picture");
      if (!this.hands.picture && asked) parts.push("There are no pictures of windows on Linux: look at the window.");
      if (!this.hands.picture || !asked)
        return { text: [...parts, ...(await this.shows(its, see, read))].join("\n\n") };
      const picture = await this.hands.picture(its.path);
      see({ picture });
      const text = parts.join("\n\n") || `The picture shows ${name}'s window.`;
      return { text, picture: picture.slice(picture.indexOf(",") + 1) };
    });
  }

  private async use(session: string, { id, name, look, steps }: Call<"use_other_app">): Promise<string> {
    const app = { id, name };
    const turn = this.guard.turnOf(session);
    const its = this.openedIn(session, app);
    const before = its.looks.get(look);
    if (!before) throw new Error(`There is no look ${look} of ${name} to go by. Look at it again.`);
    let unseen: string[] = [];
    for (const [done, step] of steps.entries()) {
      try {
        turn.throwIfAborted();
        const [at, on] = [placeOf(before, step), partOf(its.shown, before, step)];
        await this.apps.use(
          session,
          app,
          { act: doing(step), ...(at && { at }), ...(on !== null && { on }) },
          async (signal, see) => {
            try {
              await this.step(its.path, look, step, signal);
            } finally {
              // Also when it failed or you stopped Claude: a part of it can be done, and you see what that did.
              await wait(SETTLE_MS);
              unseen = await this.shows(its, see);
            }
          },
        );
      } catch (err) {
        const named = "name" in step ? `${step.do} ${JSON.stringify(step.name)}` : step.do;
        const rest = done === 0 ? "" : " What came before it was done.";
        throw new Error(`Step ${done + 1} (${named}) failed: ${whyOf(err)}${rest} Look before you go on.`);
      }
    }
    return this.apps.use(session, app, { act: `looks at ${name}` }, async (_signal, see) => {
      // The steps were done also when the window can't be read after them, or Claude would do them again.
      const now = await this.told(its).then(
        async (shown) => {
          if (!this.hands.picture) await this.shows(its, see, shown);
          return inWords("Its window now", shown);
        },
        (err: unknown) => `The window can't be read now: ${whyOf(err)}`,
      );
      return ["Done.", now, ...unseen].join("\n\n");
    });
  }

  private async step(path: string, look: number, step: OtherAppStep, signal: AbortSignal): Promise<void> {
    switch (step.do) {
      case "click":
        return this.hands.click(path, { ...step, look });
      case "fill":
        return this.hands.fill(path, { ...step, look }, step.text);
      case "type":
        return this.hands.type(path, step.text, signal);
      case "press":
        return this.hands.press(path, step.key, signal);
      case "scroll":
        return this.hands.scroll(path, { ...step, look }, step.pages);
    }
  }
}

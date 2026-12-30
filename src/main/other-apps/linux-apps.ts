// What sees and uses other apps on Linux (plan CU5), as `AppControl` does on a Mac. It asks the accessibility service
// (AT-SPI), which any program you run may do, so only what has passed `AppGuard` may ask this.

import type { AppRead } from "../../shared/other-app.js";
import type { AppLook, AppPart, FoundApp, PartRef } from "./app-control.js";
import type { HandsByWords, UsedWindow } from "./claudes-other-apps.js";
import { Bus, DBusError, type Variant } from "./dbus.js";
import type { Installed, InstalledApps } from "./linux-installed.js";

/** An object in an app: the app's name on the bus, and the object's path. */
type Ref = [string, string];

const [ACCESSIBLE, ACTION, TEXT, EDITABLE, VALUE, SELECTION, COMPONENT] = [
  ...["Accessible", "Action", "Text", "EditableText", "Value", "Selection", "Component"],
].map((name) => `org.a11y.atspi.${name}`) as [string, string, string, string, string, string, string];
const PROPERTIES = "org.freedesktop.DBus.Properties";
const DESKTOP: Ref = ["org.a11y.atspi.Registry", "/org/a11y/atspi/accessible/root"];

/** The states used here, by their numbers in AT-SPI. */
const STATE = {
  ...{
    active: 1,
    checked: 4,
    editable: 7,
    focused: 12,
    modal: 16,
    manyLines: 17,
    pressed: 20,
    selectable: 22,
    selected: 23,
  },
  ...{ sensitive: 24, showing: 25, visible: 30, checkable: 41 },
};

/** Where an object would be that isn't there. */
const NOTHING = "/org/a11y/atspi/null";

/** A relation's number in AT-SPI. */
const LABELLED_BY = 2;

/** The same bounds as on a Mac: the most of a window that is told, and that is gone through for it. */
const MOST_PARTS = 600;
const MOST_LETTERS = 500;
const MOST_VISITS = 6000;
const MOST_DEPTH = 100;
const MOST_MS = 12_000;
/** The most that is spent on what only the user sees. */
const GLANCE_MS = 1_000;
const KEPT_LOOKS = 20;

/** Parts told also when they have no name. Others, such as groups, then say nothing. */
const TOLD =
  /button|check ?box|radio|text box|^entry$|^text$|password|combo ?box|slider|spin|switch|scroll bar|menu item|page tab$|list item|link/;
const LABEL = /^(?:label|static|text)$/;
/** What counts as a click, the likeliest first, by the names that GTK, Qt and Chromium give it. */
const CLICKS = [
  "click",
  "press",
  "activate",
  "toggle",
  "jump",
  "check",
  "uncheck",
  "select",
  "open",
  "popup",
  "showmenu",
];

interface Node {
  ref: Ref;
  role: string;
  name: string;
  states: ReadonlySet<number>;
  has: ReadonlySet<string>;
}

/** What a part holds. */
interface Held {
  value?: string;
  more?: true;
  untold?: true;
}

const isSecret = ({ role }: Node) => role.includes("password");

const isField = ({ states }: Node) => states.has(STATE.editable);

function checkWritable(node: Node): void {
  if (isSecret(node)) throw new Error("It holds a password, which only the user types.");
  if (!isField(node)) throw new Error("It is no field that can be filled in.");
  // Chromium's, and so Electron's.
  if (!node.has.has(EDITABLE)) throw new Error("On Linux this app lets no other program write in its fields.");
}

function stateIn(node: Node): string | null {
  const { states, role } = node;
  if (states.has(STATE.checkable) || /check|radio|toggle|switch/.test(role))
    return states.has(STATE.checked) || states.has(STATE.pressed) ? "on" : "off";
  return states.has(STATE.selected) ? "selected" : null;
}

/** What a part is in. */
interface Above {
  depth: number;
  name: string;
  /** Whether what doesn't show is told too. */
  all: boolean;
  /** It is in a menu bar. */
  bar: boolean;
}

/** A web page tells of what is further down as visible, not as showing, and so does a menu that is closed. */
const shows = ({ states }: Node, all: boolean) => states.has(STATE.showing) || (all && states.has(STATE.visible));

function insideOf({ role }: Node, above: Above, menus: boolean): Pick<Above, "all" | "bar"> {
  const bar = above.bar || role === "menu bar";
  return { bar, all: above.all || role.startsWith("document") || (menus && bar) };
}

export class LinuxApps implements HandsByWords {
  private buses: Promise<{ session: Bus; apps: Bus }> | null = null;
  private readonly told = new Map<number, { path: string; parts: Node[] }>();
  private looks = 0;
  /** Wayland gives no program a picture of another's window. */
  readonly picture = null;
  /**
   * The field that was clicked or typed in last in each app, by its path: typing goes there. GTK 4 lets no other program
   * move its cursor, and leaves it before what was typed, so `at` says where the text goes on then.
   */
  private readonly typing = new Map<string, { ref: Ref; at: number | null }>();

  constructor(
    private readonly installed: InstalledApps,
    /** Where the session's bus is. */
    private readonly address: string,
  ) {}

  /** Linux asks nobody; this throws when the accessibility service can't be reached. */
  async allows() {
    await this.connected();
    return { accessibility: true, recording: true };
  }

  askToBeAllowed() {
    return this.allows();
  }

  async find(what: string): Promise<FoundApp[]> {
    const found = await this.installed.find(what);
    return Promise.all(
      found.map(async (app) => ({
        ...{ id: app.id, name: app.name, path: app.path, program: app.program },
        running: (await this.rootOf(app)) !== null,
      })),
    );
  }

  async start(path: string): Promise<void> {
    await this.installed.start(await this.at(path));
  }

  async look(path: string, menus = false): Promise<AppLook> {
    const window = await this.windowOf(path);
    const { parts, nodes, cut } = await this.gather(window, menus);
    if (menus && nodes.length === 0)
      throw new Error("It has no menu bar. Its menus open from buttons in its window: click one, then look again.");
    // Chromium, and so Electron, tells of its pages only to a screen reader it knows, or when started so.
    if (nodes.length === 0)
      throw new Error(
        "The app says nothing of what its window holds. One made with Electron or Chromium does when it is started with --force-renderer-accessibility.",
      );
    const look = ++this.looks;
    this.told.set(look, { path, parts: nodes });
    this.told.delete(look - KEPT_LOOKS);
    // Wayland tells no program where another's window is, so no part has a place.
    return { look, window: window.ref.join(), title: menus ? "" : window.name, size: [0, 0], parts, cut };
  }

  /** The window for the user to see between two steps: Claude goes on once it is read, and has no numbers from it. */
  async read(path: string): Promise<AppRead & Pick<AppLook, "window">> {
    const window = await this.windowOf(path);
    const { parts, cut } = await this.gather(window, false, GLANCE_MS);
    return { window: window.ref.join(), title: window.name, parts, cut };
  }

  /** The window that `read` or `look` told of as `which`, as it is now. */
  async window(path: string, which: string): Promise<UsedWindow> {
    const app = await this.at(path);
    const all = await this.windowsOf(app);
    const its = all.find(({ ref }) => ref.join() === which);
    if (!its) throw new Error("The window that Claude used is no longer open.");
    return { title: its.name, entry: app.entry, alone: all.filter(({ name }) => name === its.name).length === 1 };
  }

  async click(path: string, part: PartRef): Promise<void> {
    const node = await this.part(path, part);
    this.typing.delete(path);
    if (isField(node)) {
      const at = (await this.focus(node)) ? null : await this.lengthOf(node.ref);
      this.typing.set(path, { ref: node.ref, at });
      return;
    }
    const action = await this.actionOf(node, CLICKS);
    if (action !== null) return this.act(node, action, "click");
    const parent = await this.property(node.ref, ACCESSIBLE, "Parent", "(so)");
    if (node.states.has(STATE.selectable) && (await this.node(parent as Ref)).has.has(SELECTION)) {
      const [index] = await this.ask(node.ref, `${ACCESSIBLE}.GetIndexInParent`, { gives: "i" });
      const select = { types: "i", args: [index], gives: "b" };
      return this.did(this.ask(parent as Ref, `${SELECTION}.SelectChild`, select), "click");
    }
    throw new Error("The app gives no way to click it. Click a part in it or around it, or use another way there.");
  }

  async fill(path: string, part: PartRef, text: string): Promise<void> {
    const node = await this.part(path, part);
    if (node.has.has(VALUE) && !isSecret(node)) {
      const to = Number(text);
      if (text.trim() === "" || !Number.isFinite(to)) throw new Error("It holds a number, so fill in one.");
      const set = { types: "ssv", args: [VALUE, "CurrentValue", { type: "d", value: to }] };
      await this.took(this.ask(node.ref, `${PROPERTIES}.Set`, set), "number");
      return;
    }
    checkWritable(node);
    if ((await this.lengthOf(node.ref)) > MOST_LETTERS)
      throw new Error("It holds more than you were told, and all of it would be replaced. Type in it instead.");
    await this.did(this.ask(node.ref, `${EDITABLE}.SetTextContents`, { types: "s", args: [text], gives: "b" }), "text");
  }

  scroll(): Promise<void> {
    return Promise.reject(
      new Error("Nothing can be scrolled on Linux. Fill in a scroll bar's number instead, or use a part further down."),
    );
  }

  /** Only what the focused part does at Enter: Linux lets no program press keys in another. */
  async press(path: string, key: string, signal: AbortSignal): Promise<void> {
    if (key !== "Enter") throw new Error("Only Enter can be pressed on Linux. Click the button or menu item instead.");
    const node = await this.focused(path);
    signal.throwIfAborted();
    await this.enter(node);
  }

  async type(path: string, text: string, signal: AbortSignal): Promise<void> {
    const field = await this.focused(path);
    checkWritable(field);
    // In a field of one line, a line's end is Enter.
    const pieces = field.states.has(STATE.manyLines) ? [text] : text.split("\n");
    for (const [i, piece] of pieces.entries()) {
      signal.throwIfAborted();
      if (i > 0) await this.enter(field);
      if (piece !== "") await this.insert(path, field.ref, piece);
    }
  }

  private async insert(path: string, ref: Ref, piece: string): Promise<void> {
    const cursor = async () => (await this.property(ref, TEXT, "CaretOffset", "i")) as number;
    const before = await cursor();
    const its = this.typing.get(path);
    const kept = its?.ref[1] === ref[1] ? its.at : null;
    const at = Math.min(kept ?? before, await this.lengthOf(ref));
    const insert = { types: "isi", args: [at, piece, Buffer.byteLength(piece)], gives: "b" };
    await this.did(this.ask(ref, `${EDITABLE}.InsertText`, insert), "text");
    const moved = (await cursor()) !== before;
    this.typing.set(path, { ref, at: moved ? null : at + [...piece].length });
  }

  private async enter(node: Node): Promise<void> {
    const action = await this.actionOf(node, isField(node) ? ["activate"] : CLICKS);
    if (action === null) throw new Error("Enter does nothing there that the app tells of.");
    await this.act(node, action, "key");
  }

  // The buses ---------------------------------------------------------------------------------------------------------

  private async connected(): Promise<{ session: Bus; apps: Bus }> {
    this.buses ??= this.connect();
    const asked = this.buses;
    // All who ask at once share it, and the next ask after it is gone is for a new one.
    const lost = () => {
      if (this.buses === asked) this.buses = null;
    };
    const now = await asked.catch((err: unknown) => {
      lost();
      throw err;
    });
    if (!now.session.closed && !now.apps.closed) return now;
    lost();
    now.session.close();
    now.apps.close();
    return this.connected();
  }

  private async connect(): Promise<{ session: Bus; apps: Bus }> {
    let session: Bus | null = null;
    try {
      session = await Bus.connect(this.address);
      const where = { to: "org.a11y.Bus", path: "/org/a11y/bus" };
      const [address] = await session.call({ ...where, method: "org.a11y.Bus.GetAddress", gives: "s" });
      return { session, apps: await Bus.connect(address as string) };
    } catch (err) {
      session?.close();
      throw new Error(
        "MoonVane can't reach this computer's accessibility service (at-spi2-core), by which it uses other apps.",
        {
          cause: err,
        },
      );
    }
  }

  private async ask(
    [to, path]: Ref,
    method: string,
    how: { types?: string; args?: unknown[]; gives?: string } = {},
  ): Promise<unknown[]> {
    return (await this.connected()).apps.call({ to, path, method, ...how });
  }

  /** A property's value; throws when it isn't of the type. */
  private async property(ref: Ref, of: string, name: string, type: string): Promise<unknown> {
    const [got] = (await this.ask(ref, `${PROPERTIES}.Get`, { types: "ss", args: [of, name], gives: "v" })) as [
      Variant,
    ];
    if (got.type !== type) throw new Error(`The app gives ${name} as ${got.type}, not ${type}.`);
    return got.value;
  }

  // The apps ----------------------------------------------------------------------------------------------------------

  private async at(path: string): Promise<Installed> {
    const [app] = await this.installed.find(path);
    if (!app) throw new Error("The app is no longer there.");
    return app;
  }

  private async children(ref: Ref): Promise<Ref[]> {
    const [all] = await this.ask(ref, `${ACCESSIBLE}.GetChildren`, { gives: "a(so)" });
    return (all as Ref[]).filter(([, path]) => path !== NOTHING);
  }

  /** Where the app that runs tells of its windows; null when none of those that tell is it. */
  private async rootOf(app: Installed): Promise<Ref | null> {
    const { session, apps } = await this.connected();
    const bus = { to: "org.freedesktop.DBus", path: "/org/freedesktop/DBus", types: "s", gives: "u" };
    const method = "org.freedesktop.DBus.GetConnectionUnixProcessID";
    const pidOf = async (on: Bus, name: string) => {
      try {
        return (await on.call({ ...bus, method, args: [name] }))[0] as number;
      } catch (err) {
        // Nobody has that name, or has quit meanwhile.
        if (err instanceof DBusError) return null;
        throw err;
      }
    };
    // A Flatpak's process is one between it and the bus, the same for both buses.
    const named = app.byEntry && app.id.includes(".") ? await pidOf(session, app.id) : null;
    for (const root of await this.children(DESKTOP)) {
      const pid = await pidOf(apps, root[0]);
      if (pid === null) continue;
      if (pid === named || (await this.installed.runs(app, pid))) return root;
    }
    return null;
  }

  private async windowsOf(app: Installed): Promise<Node[]> {
    const root = await this.rootOf(app);
    if (!root) throw new Error("The app isn't open, or tells no other program what its window holds.");
    return Promise.all((await this.children(root)).map((ref) => this.node(ref)));
  }

  private async windowOf(path: string): Promise<Node> {
    const all = await this.windowsOf(await this.at(path));
    const windows = all.filter(({ states }) => states.has(STATE.showing));
    const front = [STATE.active, STATE.modal].map((state) => windows.find(({ states }) => states.has(state)));
    const window = front.find((one) => one !== undefined) ?? windows[0];
    if (!window) throw new Error("The app has no window.");
    return window;
  }

  // What a window holds -----------------------------------------------------------------------------------------------

  private async node(ref: Ref): Promise<Node> {
    const [[role], name, [states], [has]] = (await Promise.all([
      this.ask(ref, `${ACCESSIBLE}.GetRoleName`, { gives: "s" }),
      this.property(ref, ACCESSIBLE, "Name", "s"),
      this.ask(ref, `${ACCESSIBLE}.GetState`, { gives: "au" }),
      this.ask(ref, `${ACCESSIBLE}.GetInterfaces`, { gives: "as" }),
    ])) as [[string], string, [number[]], [string[]]];
    const set = states.flatMap((word, i) =>
      [...Array(32).keys()].filter((bit) => (word >>> bit) & 1).map((bit) => i * 32 + bit),
    );
    return { ref, role, name: name || (await this.hint(ref, role, has)), states: new Set(set), has: new Set(has) };
  }

  /** What a part without a name of its own is called: by the label beside it, or by what stands in the empty field. */
  private async hint(ref: Ref, role: string, has: string[]): Promise<string> {
    if (!TOLD.test(role)) return "";
    const [relations] = await this.ask(ref, `${ACCESSIBLE}.GetRelationSet`, { gives: "a(ua(so))" });
    const [label] = (relations as [number, Ref[]][]).find(([kind]) => kind === LABELLED_BY)?.[1] ?? [];
    const name = label && (await this.labelled(label));
    if (name) return name;
    return (has.includes(EDITABLE) && (await this.attributes(ref)).get("placeholder-text")) || "";
  }

  /** A label's words. GTK 4 gives those of a menu's item only as its text. */
  private async labelled(label: Ref): Promise<string> {
    const name = (await this.property(label, ACCESSIBLE, "Name", "s")) as string;
    if (name) return name;
    const [has] = (await this.ask(label, `${ACCESSIBLE}.GetInterfaces`, { gives: "as" })) as [string[]];
    return has.includes(TEXT) ? await this.textOf(label) : "";
  }

  private async lengthOf(ref: Ref): Promise<number> {
    return (await this.property(ref, TEXT, "CharacterCount", "i")) as number;
  }

  /** The beginning of its text. */
  private async textOf(ref: Ref): Promise<string> {
    // GTK 4 takes -1 for the end in some fields only.
    const count = await this.lengthOf(ref);
    const range = { types: "ii", args: [0, Math.min(count, MOST_LETTERS)], gives: "s" };
    const [text] = (await this.ask(ref, `${TEXT}.GetText`, range)) as [string];
    // It stands for a picture or a link, which is a part of its own.
    return text.replaceAll("\uFFFC", "").trim();
  }

  private async attributes(ref: Ref): Promise<Map<string, string>> {
    const [all] = await this.ask(ref, `${ACCESSIBLE}.GetAttributes`, { gives: "a{ss}" });
    return new Map(all as [string, string][]);
  }

  private async held(node: Node): Promise<Held> {
    if (isSecret(node)) return { untold: true };
    const state = stateIn(node);
    if (state) return { value: state };
    if (node.has.has(VALUE)) return { value: String(await this.property(node.ref, VALUE, "CurrentValue", "d")) };
    if (!node.has.has(TEXT) || (node.name && !isField(node))) return {};
    const count = await this.lengthOf(node.ref);
    if (count === 0) return isField(node) ? { value: "" } : {};
    // GTK 4 gives a password as plain text, and nothing tells its field from any other of one line.
    const oneLine = (isField(node) || node.has.has(EDITABLE)) && !node.states.has(STATE.manyLines);
    if (oneLine && (await this.attributes(node.ref)).get("toolkit") === "GTK") return { untold: true };
    const value = await this.textOf(node.ref);
    return { ...(value && { value }), ...(count > MOST_LETTERS && { more: true as const }) };
  }

  /** The parts of the window that show, or those of its menu bar, from top to bottom. */
  private async gather(
    window: Node,
    menus: boolean,
    most = MOST_MS,
  ): Promise<{ parts: AppPart[]; nodes: Node[]; cut: boolean }> {
    const [parts, nodes]: [AppPart[], Node[]] = [[], []];
    const until = Date.now() + most;
    let [visits, cut] = [0, false];
    const walk = async (ref: Ref, deep: number, above: Above): Promise<void> => {
      if (parts.length >= MOST_PARTS || ++visits > MOST_VISITS || deep > MOST_DEPTH || Date.now() > until) {
        cut = true;
        return;
      }
      const node = await this.node(ref);
      const inside = insideOf(node, above, menus);
      if (!shows(node, inside.all)) return;
      const part = menus && !above.bar ? null : await this.partOf(node, above);
      if (part) {
        parts.push(part);
        nodes.push(node);
      }
      const below = part ? { depth: above.depth + 1, name: node.name, ...inside } : { ...above, ...inside };
      for (const child of await this.children(ref)) await walkIn(child, deep + 1, below);
    };
    const walkIn = async (ref: Ref, deep: number, above: Above): Promise<void> => {
      try {
        await walk(ref, deep, above);
      } catch (err) {
        // It has gone meanwhile, as in a list that is drawn again.
        if (!(err instanceof DBusError)) throw err;
        cut = true;
      }
    };
    const top = { depth: 0, name: "", all: false, bar: false };
    for (const child of await this.children(window.ref)) await walkIn(child, 0, top);
    return { parts, nodes, cut };
  }

  /** What is told of a part; null for one that says nothing, such as a group. */
  private async partOf(node: Node, above: Above): Promise<AppPart | null> {
    const { role, name, states } = node;
    // A button's own label says its name once more.
    if (LABEL.test(role) && name === above.name) return null;
    const held = await this.held(node);
    if (!name && held.value === undefined && !TOLD.test(role)) return null;
    return { role, name, ...held, enabled: states.has(STATE.sensitive), depth: above.depth };
  }

  /** The part that a look told of, if it still has that name. */
  private async part(path: string, { look, on, name }: PartRef): Promise<Node> {
    const told = this.told.get(look);
    if (told?.path !== path) throw new Error("That was too long ago. Look at the app again.");
    const before = told.parts[on];
    if (!before) throw new Error(`[${on}] isn't in the app.`);
    const now = await this.node(before.ref).catch((err: unknown) => {
      throw new Error(`[${on}] is no longer in the app.`, { cause: err });
    });
    if (now.role !== before.role || now.name !== name)
      throw new Error(
        now.name ? `Part ${on} is called ${JSON.stringify(now.name)} now.` : `Part ${on} has no name now.`,
      );
    if (!now.states.has(STATE.sensitive)) throw new Error("It is disabled.");
    return now;
  }

  /** Where typing goes: the field that was clicked, or what the app says has the focus. */
  private async focused(path: string): Promise<Node> {
    const typing = this.typing.get(path);
    const field = typing && (await this.node(typing.ref).catch(() => null));
    if (field && [STATE.showing, STATE.sensitive].every((state) => field.states.has(state))) return field;
    const { nodes } = await this.gather(await this.windowOf(path), false);
    const node = nodes.find(({ states }) => states.has(STATE.focused));
    if (!node) throw new Error("The app doesn't say where its keys go. Click a field first.");
    return node;
  }

  /** False when the app lets no other program do that, as GTK 4. What is typed goes to the field all the same. */
  private async focus({ ref }: Node): Promise<boolean> {
    try {
      await this.did(this.ask(ref, `${COMPONENT}.GrabFocus`, { gives: "b" }), "click");
      return true;
    } catch (err) {
      if (!(err instanceof DBusError && err.kind.endsWith(".NotSupported"))) throw err;
      return false;
    }
  }

  // What is done ------------------------------------------------------------------------------------------------------

  /** The number of the first of `names` that the part can do. */
  private async actionOf({ ref, has }: Node, names: string[]): Promise<number | null> {
    if (!has.has(ACTION)) return null;
    const count = (await this.property(ref, ACTION, "NActions", "i")) as number;
    const can: string[] = [];
    // By number, since the list of them all gives their names in the user's language.
    for (let i = 0; i < Math.min(count, MOST_DEPTH); i++) {
      const [name] = await this.ask(ref, `${ACTION}.GetName`, { types: "i", args: [i], gives: "s" });
      can.push((name as string).toLowerCase());
    }
    const which = names.map((name) => can.indexOf(name)).find((at) => at >= 0);
    return which ?? null;
  }

  private act({ ref }: Node, action: number, what: string): Promise<void> {
    return this.did(this.ask(ref, `${ACTION}.DoAction`, { types: "i", args: [action], gives: "b" }), what);
  }

  private async took(asked: Promise<unknown[]>, what: string): Promise<unknown[]> {
    try {
      return await asked;
    } catch (err) {
      if (err instanceof DBusError && err.kind.endsWith(".NoReply"))
        throw new Error(`The app didn't answer. The ${what} may have been done, so look before you do it again.`, {
          cause: err,
        });
      throw err;
    }
  }

  private async did(asked: Promise<unknown[]>, what: string): Promise<void> {
    const [done] = await this.took(asked, what);
    if (done !== true) throw new Error(`The app didn't take the ${what}.`);
  }
}

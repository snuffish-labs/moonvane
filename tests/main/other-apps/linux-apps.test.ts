import { afterEach, expect, it, vi } from "vitest";
import { LinuxApps } from "../../../src/main/other-apps/linux-apps.js";
import type { Installed } from "../../../src/main/other-apps/linux-installed.js";
import { InstalledApps } from "../../../src/main/other-apps/linux-installed.js";
import { type Asked, fakeBus } from "../../helpers/fake-bus.js";

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

/** An object of an app's, as it tells of it. */
interface Its {
  role: string;
  name?: string;
  states?: number[];
  text?: string;
  value?: number;
  can?: string[];
  has?: string[];
  attributes?: [string, string][];
  labelledBy?: string;
  /** The names of the objects in it. */
  holds?: string[];
}
type App = Record<string, Its>;

const [ACTIVE, CHECKED, EDITABLE, FOCUSED, MANY_LINES, SELECTABLE, SENSITIVE, SHOWING, VISIBLE, CHECKABLE] = [
  ...[1, 4, 7, 12, 17, 22, 24, 25, 30, 41],
] as [number, number, number, number, number, number, number, number, number, number];
const SHOWN = [SENSITIVE, SHOWING, VISIBLE];

const words = (states: number[]) => {
  const bits = [0, 0];
  for (const state of states) bits[state >> 5] = ((bits[state >> 5] ?? 0) | (1 << (state & 31))) >>> 0;
  return bits;
};

const calculator: Installed = {
  ...{ id: "org.test.Calculator", name: "Calculator", path: "/share/org.test.Calculator.desktop" },
  ...{ entry: "org.test.Calculator.desktop", program: "/bin/none", byEntry: true, start: null },
};

/** The apps on the disk are given; the rest is asked of a real bus, where `app` answers as an app does. */
class Given extends InstalledApps {
  constructor(private readonly app: Installed) {
    super({});
  }
  override find = async (what: string) => ([this.app.path, calculator.id].includes(what) ? [this.app] : []);
}

async function setUp(app: App, installed = calculator) {
  const done: string[] = [];
  const ref = (name: string) => [":1.5", `/its/${name}`];
  const interfacesOf = ({ text, value, can, has = [] }: Its) => [
    ...["Accessible", ...(text === undefined ? [] : ["Text"]), ...(value === undefined ? [] : ["Value"])],
    ...[...(can ? ["Action"] : []), ...has],
  ];
  const propertyOf = (its: Its, name: string): [string, unknown] => {
    if (name === "Name") return ["s", its.name ?? ""];
    if (name === "CharacterCount") return ["i", [...(its.text ?? "")].length];
    // As GTK 4, whose cursor stays before what another program types.
    if (name === "CaretOffset") return ["i", 0];
    if (name === "CurrentValue") return ["d", its.value];
    if (name === "NActions") return ["i", its.can?.length];
    return ["(so)", ref(Object.keys(app).find((one) => app[one]?.holds?.includes(name)) ?? "root")];
  };
  const does = (what: string): ["b", boolean] => {
    done.push(what);
    return ["b", true];
  };
  /** What an object answers to each method, by its name. */
  const answers: Record<string, (its: Its, name: string, args: unknown[]) => [string, ...unknown[]]> = {
    GetChildren: (its) => ["a(so)", (its.holds ?? []).map(ref)],
    GetRoleName: (its) => ["s", its.role],
    GetState: (its) => ["au", words(its.states ?? SHOWN)],
    GetInterfaces: (its) => ["as", interfacesOf(its).map((one) => `org.a11y.atspi.${one}`)],
    GetAttributes: (its) => ["a{ss}", its.attributes ?? []],
    GetRelationSet: (its) => ["a(ua(so))", its.labelledBy ? [[2, [ref(its.labelledBy)]]] : []],
    GetText: (its, _name, [from, to]) => ["s", [...(its.text ?? "")].slice(Number(from), Number(to)).join("")],
    GetName: (its, _name, [at]) => ["s", its.can?.[Number(at)]],
    GetIndexInParent: () => ["i", 1],
    Get: (its, name, [, what]) => {
      const [type, value] = propertyOf(its, what === "Parent" ? name : String(what));
      return ["v", { type, value }];
    },
    Set: (_its, name, [, , to]) => {
      done.push(`set ${name} ${(to as { value: number }).value}`);
      return [""];
    },
    GrabFocus: () => {
      throw Object.assign(new Error("No."), { name: "org.freedesktop.DBus.Error.NotSupported" });
    },
    InsertText: (its, name, [at, text]) => {
      const now = [...(its.text ?? "")];
      its.text = [...now.slice(0, Number(at)), text, ...now.slice(Number(at))].join("");
      return does(`typed in ${name}`);
    },
    DoAction: (its, name, [at]) => does(`${its.can?.[Number(at)]} ${name}`),
  };
  const says = ({ to, path, method, args }: Asked): [string, ...unknown[]] => {
    const what = method.slice(method.lastIndexOf(".") + 1);
    if (what === "GetAddress") return ["s", bus.address];
    if (what === "GetConnectionUnixProcessID") return ["u", 4_000_000];
    if (to === "org.a11y.atspi.Registry") return ["a(so)", [ref("root")]];
    const name = path.slice("/its/".length);
    const its = app[name];
    if (!its) throw Object.assign(new Error("Gone."), { name: "org.freedesktop.DBus.Error.UnknownObject" });
    return answers[what]?.(its, name, args) ?? does(`${what} ${name} ${args.join(" ")}`);
  };
  const bus = await fakeBus(says);
  const apps = new LinuxApps(new Given(installed), bus.address);
  closing.push(bus.close);
  const at = calculator.path;
  /** The part of a name, as the look that just was tells of it. */
  const part = async (name: string) => {
    const { look, parts } = await apps.look(at);
    return { look, on: parts.findIndex((one) => one.name === name), name };
  };
  return { apps, at, part, done, bus };
}

const inWindow = (parts: App): App => ({
  root: { role: "application", holds: ["behind", "window"] },
  behind: { role: "frame", name: "Behind" },
  window: { role: "frame", name: "Calculator", states: [...SHOWN, ACTIVE], holds: Object.keys(parts) },
  ...parts,
});
const field = { role: "text box", states: [...SHOWN, EDITABLE], has: ["EditableText", "Component"] };

it("finds an app and says whether it is open", async () => {
  const { apps } = await setUp(inWindow({}));
  const { id, name, path, program } = calculator;
  expect(await apps.find("org.test.Calculator")).toEqual([{ id, name, path, program, running: true }]);
});

it("tells what the window in front holds, without groups, what doesn't show and labels said twice", async () => {
  const app = inWindow({
    group: { role: "group", holds: ["seven", "closed"] },
    agree: { role: "check box", name: "Agree", states: [...SHOWN, CHECKABLE, CHECKED] },
    off: { role: "button", name: "Off", states: [SHOWING, VISIBLE] },
    sound: { role: "slider", value: 4 },
  });
  app.seven = { role: "button", name: "7", holds: ["label"] };
  app.label = { role: "label", name: "7" };
  app.closed = { role: "button", name: "Closed", states: [SENSITIVE, VISIBLE] };
  if (app.window) app.window.holds = ["group", "agree", "off", "sound"];
  const { apps, at } = await setUp(app);
  expect(await apps.look(at)).toEqual({
    ...{ look: 1, window: ":1.5,/its/window", title: "Calculator", size: [0, 0], cut: false },
    parts: [
      { role: "button", name: "7", enabled: true, depth: 0 },
      { role: "check box", name: "Agree", value: "on", enabled: true, depth: 0 },
      { role: "button", name: "Off", enabled: false, depth: 0 },
      { role: "slider", name: "", value: "4", enabled: true, depth: 0 },
    ],
  });
});

it("names a part by its label, or by what stands in the empty field", async () => {
  const { apps, at } = await setUp(
    inWindow({
      item: { role: "menu item", labelledBy: "words" },
      words: { role: "label", text: "About", states: [] },
      who: { ...field, attributes: [["placeholder-text", "Name"]] },
    }),
  );
  expect((await apps.look(at)).parts.map(({ name }) => name)).toEqual(["About", "Name"]);
});

it("tells how the desktop would name the window that was read, whichever is in front now", async () => {
  const app = inWindow({ seven: { role: "button", name: "7", can: ["click"] } });
  const { apps, at } = await setUp(app);
  const { window = "" } = await apps.read(at);
  const its = { title: "Calculator", entry: "org.test.Calculator.desktop" };
  app.behind = { role: "frame", name: "Behind", states: [...SHOWN, ACTIVE] };
  app.window = { role: "frame", name: "Calculator", states: SHOWN, holds: ["seven"] };
  expect(await apps.window(at, window)).toEqual({ ...its, alone: true });
  app.behind = { role: "frame", name: "Calculator" };
  expect(await apps.window(at, window)).toEqual({ ...its, alone: false });
  app.root = { role: "application", holds: ["behind"] };
  await expect(apps.window(at, window)).rejects.toThrow("no longer open");
});

it("shows you the window without a number that would push out one Claude goes by", async () => {
  const { apps, at, part } = await setUp(inWindow({ seven: { role: "button", name: "7", can: ["click"] } }));
  const seven = await part("7");
  for (let i = 0; i < 25; i++) expect((await apps.read(at)).parts).toMatchObject([{ role: "button", name: "7" }]);
  await expect(apps.click(at, seven)).resolves.toBeUndefined();
});

it("never tells what a password field holds, nor a GTK 4 field that can be one", async () => {
  const gtk: [string, string][] = [["toolkit", "GTK"]];
  const { apps, at, part, done } = await setUp(
    inWindow({
      secret: { ...field, role: "password text", name: "Secret", text: "hunter2" },
      line: { ...field, name: "Line", text: "hunter2", attributes: gtk },
      shown: { ...field, states: SHOWN, text: "hunter2", attributes: gtk },
      notes: { ...field, name: "Notes", text: "one\ntwo", states: [...field.states, MANY_LINES], attributes: gtk },
    }),
  );
  const { parts } = await apps.look(at);
  expect(JSON.stringify(parts)).not.toContain("hunter2");
  expect(parts[0]).toHaveProperty("untold", true);
  expect(parts[1]).toHaveProperty("untold", true);
  expect(parts[2]).toHaveProperty("untold", true);
  expect(parts[3]).toHaveProperty("value", "one\ntwo");
  await expect(apps.fill(at, await part("Secret"), "x")).rejects.toThrow("password");
  await apps.click(at, await part("Secret"));
  await expect(apps.type(at, "x", new AbortController().signal)).rejects.toThrow("password");
  expect(done).toEqual([]);
});

it("tells all of a web page and of the menus, and only what shows elsewhere", async () => {
  const further = [SENSITIVE, VISIBLE];
  const app = inWindow({
    bar: { role: "menu bar", holds: ["file"] },
    page: { role: "document web", name: "Page", holds: ["far"] },
  });
  app.file = { role: "menu", name: "File", holds: ["save"] };
  app.save = { role: "menu item", name: "Save", states: further };
  app.far = { role: "push button", name: "Far", states: further };
  const { apps, at } = await setUp(app);
  expect((await apps.look(at)).parts.map(({ name }) => name)).toEqual(["File", "Page", "Far"]);
  expect((await apps.look(at, true)).parts.map(({ name }) => name)).toEqual(["File", "Save"]);
});

it("clicks by what the app calls a click, and selects a row that has none", async () => {
  const app = inWindow({
    seven: { role: "button", name: "7", can: ["menu.popup", "Click"] },
    list: { role: "list", has: ["Selection"], holds: ["row"] },
    plain: { role: "button", name: "Plain" },
  });
  app.row = { role: "list item", name: "Row", states: [...SHOWN, SELECTABLE] };
  if (app.window) app.window.holds = ["seven", "list", "plain"];
  const { apps, at, part, done } = await setUp(app);
  await apps.click(at, await part("7"));
  await apps.click(at, await part("Row"));
  await expect(apps.click(at, await part("Plain"))).rejects.toThrow("no way to click");
  expect(done).toEqual(["Click seven", "SelectChild list 1"]);
});

it("does nothing with a part that has another name by now, is gone or is disabled", async () => {
  const app = inWindow({
    send: { role: "button", name: "Send", can: ["Click"] },
    off: { role: "button", name: "Off", can: ["Click"], states: [SHOWING] },
  });
  const { apps, at, part, done } = await setUp(app);
  const send = await part("Send");
  app.send = { role: "button", name: "Delete", can: ["Click"] };
  await expect(apps.click(at, send)).rejects.toThrow('is called "Delete" now');
  delete app.send;
  await expect(apps.click(at, send)).rejects.toThrow("no longer in the app");
  await expect(apps.click(at, { ...send, on: 1, name: "Off" })).rejects.toThrow("disabled");
  await expect(apps.click(at, { ...send, look: 99 })).rejects.toThrow("too long ago");
  expect(done).toEqual([]);
});

it("fills in fields and numbers, but no field that holds more than was told", async () => {
  const { apps, at, part, done } = await setUp(
    inWindow({
      who: { ...field, name: "Who", text: "Bo" },
      long: { ...field, name: "Long", text: "x".repeat(501) },
      sound: { role: "slider", name: "Sound", value: 4 },
      chromium: { ...field, name: "Chromium", has: [] },
    }),
  );
  await apps.fill(at, await part("Who"), "Åsa");
  await apps.fill(at, await part("Sound"), "7");
  await expect(apps.fill(at, await part("Sound"), "loud")).rejects.toThrow("number");
  await expect(apps.fill(at, await part("Long"), "x")).rejects.toThrow("more than you were told");
  await expect(apps.fill(at, await part("Chromium"), "x")).rejects.toThrow("no other program write");
  expect(done).toEqual(["SetTextContents who Åsa", "set sound 7"]);
});

it("types in the field that was clicked, and otherwise in the one with the focus, and goes on after that", async () => {
  const app = inWindow({
    who: { ...field, name: "Who", text: "Bo", can: ["Activate"] },
    notes: { ...field, name: "Notes", text: "", states: [...field.states, MANY_LINES, FOCUSED] },
  });
  const { apps, at, part, done } = await setUp(app);
  const { signal } = new AbortController();
  await apps.type(at, "å\n", signal);
  await apps.type(at, "b", signal);
  expect(app.notes?.text).toBe("å\nb");
  await apps.click(at, await part("Who"));
  await apps.type(at, " 😀", signal);
  await apps.type(at, "å\n", signal);
  expect(app.who?.text).toBe("Bo 😀å");
  await apps.press(at, "Enter", signal);
  await expect(apps.press(at, "Tab", signal)).rejects.toThrow("Only Enter");
  expect(done.slice(-3)).toEqual(["typed in who", "Activate who", "Activate who"]);
});

it("knows an app from your home folder by its process alone, not by the name on the bus", async () => {
  const { apps } = await setUp(inWindow({}), { ...calculator, id: "/home/me/notes", byEntry: false });
  expect(await apps.find(calculator.id)).toEqual([expect.objectContaining({ running: false })]);
});

it("goes on with the rest when a part has gone meanwhile, and says there was more", async () => {
  const app = inWindow({ gone: { role: "button", name: "Gone" }, stays: { role: "button", name: "Stays" } });
  delete app.gone;
  const { apps, at } = await setUp(app);
  expect(await apps.look(at)).toMatchObject({ parts: [{ name: "Stays" }], cut: true });
});

it("types no more in a clicked field that doesn't show", async () => {
  const app = inWindow({ who: { ...field, name: "Who", text: "" } });
  const { apps, at, part, done } = await setUp(app);
  await apps.click(at, await part("Who"));
  app.who = { ...field, name: "Who", text: "", states: [SENSITIVE, EDITABLE] };
  await expect(apps.type(at, "x", new AbortController().signal)).rejects.toThrow("Click a field first");
  expect(done).toEqual([]);
});

it("presses nothing after you stopped it", async () => {
  const { apps, at, done } = await setUp(
    inWindow({ send: { role: "button", name: "Send", can: ["Click"], states: [...SHOWN, FOCUSED] } }),
  );
  const stop = new AbortController();
  const pressed = apps.press(at, "Enter", stop.signal);
  stop.abort(new Error("Stopped."));
  await expect(pressed).rejects.toThrow("Stopped.");
  expect(done).toEqual([]);
});

it("says so when the app tells nothing, isn't open, or the service is gone", async () => {
  const app = inWindow({});
  const { apps, at, bus } = await setUp(app);
  await expect(apps.look(at)).rejects.toThrow("--force-renderer-accessibility");
  await expect(apps.look(at, true)).rejects.toThrow("no menu bar");
  app.root = { role: "application", holds: [] };
  await expect(apps.look(at)).rejects.toThrow("no window");
  bus.close();
  await vi.waitFor(() => expect(apps.allows()).rejects.toThrow("accessibility service"));
});

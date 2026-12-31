import { afterEach, describe, expect, it, vi } from "vitest";
import { portalKey, systemKey } from "../../../src/main/other-apps/stop-key.js";
import { type Asked, fakeBus } from "../../helpers/fake-bus.js";

const DESKTOP = "/org/freedesktop/portal/desktop";
const SESSION = `${DESKTOP}/session/1_9/moonvane`;
const SHORTCUTS = "org.freedesktop.portal.GlobalShortcuts";
const text = (value: string) => ({ type: "s", value });
const pressable = [["stop-claude", [["trigger_description", text("Press <Control><Alt>period")]]]];

type Dict = [string, { value: unknown }][];
type Answer = [code: number, shortcuts: unknown[], first?: "the helper quits"] | "nothing";

const on = () => ({ pressed: vi.fn(), lost: vi.fn() });

const open: { close: () => void }[] = [];
afterEach(() => {
  for (const one of open.splice(0)) one.close();
});

/** The desktop's portal, which answers a bind with `bind`. */
async function portal({ bind = () => [0, pressable] as Answer, registry = true } = {}) {
  const asked: Asked[] = [];
  const quits = () => {
    const helper = "org.gnome.Settings.GlobalShortcutsProvider";
    bus.signal("/org/freedesktop/DBus", "org.freedesktop.DBus.NameOwnerChanged", "sss", helper, ":1.7", "");
  };
  const bus = await fakeBus((call) => {
    asked.push(call);
    const { method, args } = call;
    const said = (code: number, results: unknown[]) => {
      const token = (args.at(-1) as Dict).find(([key]) => key === "handle_token")?.[1].value;
      const request = `${DESKTOP}/request/1_9/${token}`;
      // The answer can be there before the call has returned.
      bus.signal(request, "org.freedesktop.portal.Request.Response", "ua{sv}", code, results);
      return ["o", request] as [string, string];
    };
    switch (method) {
      case "org.freedesktop.DBus.StartServiceByName":
        return ["u", 2];
      case "org.freedesktop.host.portal.Registry.Register":
        if (registry) return [""];
        throw Object.assign(new Error("No such interface"), { name: "org.freedesktop.DBus.Error.UnknownMethod" });
      case `${SHORTCUTS}.CreateSession`:
        return said(0, [["session_handle", text(SESSION)]]);
      case `${SHORTCUTS}.BindShortcuts`: {
        const answer = bind();
        if (answer === "nothing") return ["o", `${DESKTOP}/request/1_9/later`];
        if (answer[2]) quits();
        return said(answer[0], [["shortcuts", { type: "a(sa{sv})", value: answer[1] }]]);
      }
      default:
        return [""];
    }
  });
  open.push(bus);
  const onError = vi.fn();
  const writeEntry = vi.fn(async () => void asked.push({ to: "", path: "", method: ".WriteEntry", args: [] }));
  const key = portalKey(bus.address, writeEntry, onError);
  const methods = () => asked.map(({ method }) => method.slice(method.lastIndexOf(".") + 1));
  return { bus, key, asked, methods, onError };
}

const press = (bus: { signal: (...args: [string, string, string, ...unknown[]]) => void }, session = SESSION) =>
  bus.signal(DESKTOP, `${SHORTCUTS}.Activated`, "osta{sv}", session, "stop-claude", 1n, []);

describe("on a Wayland desktop", () => {
  it("asks for Ctrl+Alt+. by a name of its own, apart from MoonVane's other key, and stops Claude when it is pressed", async () => {
    const { bus, key, asked } = await portal();
    const its = on();
    await key.hold(its, new AbortController().signal);
    expect(asked.find(({ method }) => method.endsWith(".Register"))?.args[0]).toBe("moonvane-stop-key");
    const [session, shortcuts] = asked.find(({ method }) => method.endsWith(".BindShortcuts"))?.args ?? [];
    expect(session).toBe(SESSION);
    expect(shortcuts).toEqual([
      ["stop-claude", expect.arrayContaining([["preferred_trigger", text("CTRL+ALT+period")]])],
    ]);
    press(bus, `${DESKTOP}/session/1_9/another`);
    expect(its.pressed).not.toHaveBeenCalled();
    press(bus);
    await vi.waitFor(() => expect(its.pressed).toHaveBeenCalledOnce());
  });

  it.each([
    ["the user says no", [1, []], "you said no to it"],
    ["it fails", [2, []], "it didn't say why"],
    ["it knows of the key and gives none", [0, [["stop-claude", []]]], "gave MoonVane no key"],
  ] as [string, Answer, string][])("isn't held when %s", async (_when, answer, why) => {
    const { key } = await portal({ bind: () => answer });
    const its = on();
    await expect(key.hold(its, new AbortController().signal)).rejects.toThrow(why);
    expect(its.lost).not.toHaveBeenCalled();
  });

  it("has the entry for that name written before it asks", async () => {
    const { key, methods } = await portal();
    await key.hold(on(), new AbortController().signal);
    expect(methods()[0]).toBe("WriteEntry");
  });

  it("asks again when GNOME's helper quit before it answered", async () => {
    const answers: Answer[] = [
      [2, [], "the helper quits"],
      [2, [], "the helper quits"],
      [0, pressable],
    ];
    const { bus, key, methods } = await portal({ bind: () => answers.shift() ?? "nothing" });
    const its = on();
    await key.hold(its, new AbortController().signal);
    expect(methods().filter((method) => /Close|BindShortcuts/.test(method))).toEqual([
      ...["BindShortcuts", "Close", "BindShortcuts", "Close", "BindShortcuts"],
    ]);
    press(bus);
    await vi.waitFor(() => expect(its.pressed).toHaveBeenCalledOnce());
    expect(its.lost).not.toHaveBeenCalled();
  });

  it("gives up when that helper keeps quitting, and doesn't blame the user", async () => {
    const { key, methods } = await portal({ bind: () => [2, [], "the helper quits"] });
    const held = key.hold(on(), new AbortController().signal);
    await expect(held).rejects.toThrow(/quit before it answered.*may have allowed it already/);
    expect(methods().filter((method) => method === "BindShortcuts")).toHaveLength(5);
  });

  it.each<[string, Answer]>([
    ["in GNOME, which answers as if it failed", [2, []]],
    ["and the helper goes as well", [1, [], "the helper quits"]],
  ])("asks only once when the user says no %s", async (_when, answer) => {
    const { key, methods } = await portal({ bind: () => answer });
    await expect(key.hold(on(), new AbortController().signal)).rejects.toThrow("allow the shortcut");
    expect(methods().filter((method) => method === "BindShortcuts")).toHaveLength(1);
  });

  it("works with a portal that finds out by itself which app asks", async () => {
    const { key } = await portal({ registry: false });
    await expect(key.hold(on(), new AbortController().signal)).resolves.toBeUndefined();
  });

  it.each([
    ["the user takes the key away", SHORTCUTS, "ShortcutsChanged", "oa(sa{sv})", [SESSION, [["stop-claude", []]]]],
    ["the desktop ends it", "org.freedesktop.portal.Session", "Closed", "a{sv}", [[]]],
    [
      "the portal goes",
      "org.freedesktop.DBus",
      "NameOwnerChanged",
      "sss",
      ["org.freedesktop.portal.Desktop", ":1", ""],
    ],
  ])("stops Claude when %s", async (_when, from, signal, types, values) => {
    const { bus, key } = await portal();
    const its = on();
    await key.hold(its, new AbortController().signal);
    bus.signal(SESSION, `${from}.${signal}`, types, ...values);
    await vi.waitFor(() => expect(its.lost).toHaveBeenCalledOnce());
  });

  it("stops Claude when the connection breaks", async () => {
    const { bus, key } = await portal();
    const its = on();
    await key.hold(its, new AbortController().signal);
    bus.drop();
    await vi.waitFor(() => expect(its.lost).toHaveBeenCalledOnce());
  });

  it("lets go before it asks again, and stops nothing after that", async () => {
    const { bus, key, methods, onError } = await portal();
    const [first, second] = [on(), on()];
    const until = new AbortController();
    await key.hold(first, until.signal);
    until.abort();
    await key.hold(second, new AbortController().signal);
    expect(methods().filter((method) => /Close|BindShortcuts/.test(method))).toEqual([
      ...["BindShortcuts", "Close", "BindShortcuts"],
    ]);
    press(bus);
    await vi.waitFor(() => expect(second.pressed).toHaveBeenCalledOnce());
    expect([first.pressed, first.lost].flatMap((fn) => fn.mock.calls)).toEqual([]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("asks again only once a hold that was stopped halfway is over", async () => {
    const answers: Answer[] = ["nothing", [0, pressable]];
    const { key, methods } = await portal({ bind: () => answers.shift() ?? "nothing" });
    const until = new AbortController();
    const first = key.hold(on(), until.signal);
    const second = key.hold(on(), new AbortController().signal);
    await vi.waitFor(() => expect(methods()).toContain("BindShortcuts"));
    until.abort(new Error("over"));
    await expect(first).rejects.toThrow("over");
    await second;
    const asked = methods().filter((method) => /Close|CreateSession/.test(method));
    expect(asked).toEqual(["CreateSession", "Close", "CreateSession"]);
  });

  it("stops waiting for the user's answer when the turn is stopped", async () => {
    const { key, methods } = await portal({ bind: () => "nothing" });
    const until = new AbortController();
    const held = key.hold(on(), until.signal);
    await vi.waitFor(() => expect(methods()).toContain("BindShortcuts"));
    until.abort(new Error("over"));
    await expect(held).rejects.toThrow("over");
    await vi.waitFor(() => expect(methods()).toContain("Close"));
  });
});

it("on X11 is the same key, held as on a Mac", async () => {
  const held = new Map<string, () => void>();
  const keys = { register: (key: string, on: () => void) => Boolean(held.set(key, on)), unregister: vi.fn() };
  const until = new AbortController();
  await systemKey(keys, "linux").hold(on(), until.signal);
  expect([...held.keys()]).toEqual(["Control+Alt+."]);
  until.abort();
  expect(keys.unregister).toHaveBeenCalledWith("Control+Alt+.");
});

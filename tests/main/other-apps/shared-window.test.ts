import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, expect, it, vi } from "vitest";
import { pngs, shareWindow } from "../../../src/main/other-apps/shared-window.js";
import { type Asked, fakeBus } from "../../helpers/fake-bus.js";

const DESKTOP = "/org/freedesktop/portal/desktop";
const SESSION = `${DESKTOP}/session/1_9/moonvane`;
const STORE = "org.freedesktop.impl.portal.PermissionStore";
const text = (value: string) => ({ type: "s", value });
type Dict = [string, { type: string; value: unknown }][];

const window = (entry: string, title: string) => [0, 2, { type: "(ss)", value: [entry, title] }];
/** What GNOME writes down of a share. */
const written = (windows: unknown[], version = 1) => ({
  type: "(suv)",
  value: ["GNOME", version, { type: "(xxa(uuv))", value: [1n, 1n, windows] }],
});

/** A PNG of no picture: its start, one chunk that has the word IEND in it, and its end. */
function png(holds: string): Buffer {
  const chunk = (type: string, data: string) => {
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    return Buffer.concat([size, Buffer.from(`${type}${data}CRC!`)]);
  };
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IDAT", `IEND${holds}`), chunk("IEND", "")]);
}
const asPicture = (one: Buffer) => `data:image/png;base64,${one.toString("base64")}`;

const after: (() => void)[] = [];
afterEach(() => {
  for (const one of after.splice(0)) one();
});

/** A GStreamer that does what `script` says in place of reading the desktop's stream. */
function gstreamer(script: string): NodeJS.ProcessEnv {
  const folder = mkdtempSync(join(tmpdir(), "gst-"));
  after.push(() => rmSync(folder, { recursive: true, force: true }));
  writeFileSync(join(folder, "one.png"), png("a"));
  writeFileSync(join(folder, "gst-launch-1.0"), `#!/bin/sh\ncd ${folder}\n${script}\n`);
  chmodSync(join(folder, "gst-launch-1.0"), 0o755);
  return { PATH: `${folder}:${process.env.PATH}` };
}

/** GNOME, whose user answers with `code`, and which writes down `data`. */
async function desktop({ code = 0, token = true, data = written([window("calc.desktop", "Calculator")]) } = {}) {
  const asked: Asked[] = [];
  let closed = false;
  const bus = await fakeBus((call) => {
    asked.push(call);
    const { method, args } = call;
    const said = (answer: number, results: Dict) => {
      const its = (args.at(-1) as Dict).find(([key]) => key === "handle_token")?.[1].value;
      const request = `${DESKTOP}/request/1_9/${its}`;
      bus.signal(request, "org.freedesktop.portal.Request.Response", "ua{sv}", answer, results);
      return ["o", request] as [string, string];
    };
    switch (method.slice(method.lastIndexOf(".") + 1)) {
      case "StartServiceByName":
        return ["u", 2];
      case "CreateSession":
        return said(0, [["session_handle", text(SESSION)]]);
      case "SelectSources":
        return said(0, []);
      case "Start":
        return said(code, [
          ["streams", { type: "a(ua{sv})", value: [[42, []]] }],
          ...((token ? [["restore_token", text("t1")]] : []) as Dict),
        ]);
      case "Close":
        if (!closed) return [""];
        throw Object.assign(new Error("No such object"), { name: "org.freedesktop.DBus.Error.UnknownObject" });
      case "Lookup":
        return ["a{sas}v", [], data];
      default:
        return [""];
    }
  });
  after.push(bus.close);
  const methods = () => asked.map(({ method }) => method.slice(method.lastIndexOf(".") + 1));
  /** The user stops sharing in the desktop's bar. */
  const close = () => {
    closed = true;
    bus.signal(SESSION, "org.freedesktop.portal.Session.Closed", "a{sv}", []);
  };
  return { bus, asked, methods, close };
}

it("says which window the user picked, and shows its pictures until it is over", async () => {
  const { bus, asked, methods, close } = await desktop();
  const env = gstreamer('echo "$@" > asked; cat one.png one.png; exec sleep 30');
  const onError = vi.fn();
  const share = await shareWindow(bus.address, env, onError);
  expect(share?.picked).toEqual({ entry: "calc.desktop", title: "Calculator" });
  const sources = asked.find(({ method }) => method.endsWith(".SelectSources"))?.args[1];
  // Only windows, and in the way that GNOME writes down.
  expect(sources).toEqual(
    expect.arrayContaining([
      ["types", { type: "u", value: 2 }],
      ["persist_mode", { type: "u", value: 2 }],
    ]),
  );
  const seen: string[] = [];
  await share?.pictures((picture) => seen.push(picture));
  await vi.waitFor(() => expect(seen).toEqual([asPicture(png("a")), asPicture(png("a"))]));
  close();
  await vi.waitFor(() => expect(share?.over.aborted).toBe(true));
  await vi.waitFor(() => expect(methods().at(-1)).toBe("Delete"));
  expect(asked.at(-1)).toMatchObject({ to: STORE, args: ["screencast", "t1"] });
  expect(onError).not.toHaveBeenCalled();
});

it.each([
  ["the desktop writes nothing down", { token: false }],
  ["it is written in a way MoonVane doesn't know", { data: written([window("calc.desktop", "Calculator")], 2) }],
  ["there is more than one", { data: written([window("calc.desktop", "Calculator"), window("a.desktop", "A")]) }],
])("doesn't say which window it is when %s", async (_when, how) => {
  const { bus } = await desktop(how);
  const share = await shareWindow(bus.address, {}, vi.fn());
  expect(share).toMatchObject({ picked: null });
  share?.end();
});

it("is removed from what the desktop wrote down after it is closed, as closing writes it once more", async () => {
  const { bus, methods } = await desktop();
  const share = await shareWindow(bus.address, {}, vi.fn());
  share?.end();
  await vi.waitFor(() => expect(methods().slice(-2)).toEqual(["Close", "Delete"]));
  // One that ended before its first picture starts nothing.
  await expect(share?.pictures(vi.fn())).rejects.toThrow();
});

it("is none when the user picks none", async () => {
  const { bus, methods } = await desktop({ code: 1 });
  expect(await shareWindow(bus.address, {}, vi.fn())).toBeNull();
  await vi.waitFor(() => expect(methods()).toContain("Close"));
});

it.each([
  ["isn't there", () => ({ PATH: "/nowhere" }), "ENOENT"],
  ["lacks a part", () => gstreamer('echo "no element pipewiresrc" >&2; exit 1'), "no element pipewiresrc"],
])("says so when GStreamer %s", async (_what, env, why) => {
  const { bus } = await desktop();
  const share = await shareWindow(bus.address, env(), vi.fn());
  await expect(share?.pictures(vi.fn())).rejects.toThrow(why);
  await vi.waitFor(() => expect(share?.over.aborted).toBe(true));
});

it("cuts a stream into its pictures, wherever its pieces end, and leaves out one that isn't whole", async () => {
  const all = Buffer.concat([png("a"), png("bb"), png("c").subarray(0, 20)]);
  const pieces = Array.from({ length: Math.ceil(all.length / 7) }, (_, i) => all.subarray(i * 7, i * 7 + 7));
  const got: Buffer[] = [];
  for await (const one of pngs(Readable.from(pieces, { objectMode: false }))) got.push(one);
  expect(got).toEqual([png("a"), png("bb")]);
});

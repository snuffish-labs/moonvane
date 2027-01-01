// A live picture of a window that the user shares, on Wayland (plan CU5). No program can see another's window there; the
// desktop asks the user to pick one. What it then gives doesn't say which window that is, but GNOME writes it down for
// the next time, and MoonVane reads that: a picture shows only of the window Claude uses (decision 2620).

import { spawn } from "node:child_process";
import { once } from "node:events";
import type { Readable } from "node:stream";
import type { Variant } from "./dbus.js";
import { type Dict, inDict, PortalSession, SaidNo } from "./portal.js";

/** The window the user picked. */
interface Picked {
  /** The app's `.desktop` file, by its name. */
  entry: string;
  title: string;
}

export interface Share {
  /** Null when the desktop doesn't say which window it is. */
  picked: Picked | null;
  /** Takes pictures of the window, `data:` addresses, each time it changes. Rejects when this computer can't. */
  pictures: (each: (picture: string) => void) => Promise<void>;
  /** Aborts when the user stops sharing, or the window closes. */
  over: AbortSignal;
  end: () => void;
}

const WINDOWS = 2;
/** Meant to last until the user takes it back: only then is the window written down. */
const LASTING = 2;
const STORE = "org.freedesktop.impl.portal.PermissionStore";
/** The `.desktop` entry of MoonVane itself. */
const APP_ID = "moonvane";
const store = { to: STORE, path: "/org/freedesktop/impl/portal/PermissionStore" };

/** GNOME's own way of writing a window down: `("GNOME", 1, (created, used, [(id, kind, (entry, title))]))`. */
function pickedIn({ type, value }: Variant): Picked | null {
  if (type !== "(suv)") return null;
  const [by, version, its] = value as [string, number, Variant];
  if (by !== "GNOME" || version !== 1 || its.type !== "(xxa(uuv))") return null;
  const [, , [first, ...more]] = its.value as [bigint, bigint, [number, number, Variant][]];
  if (!first || more.length > 0 || first[1] !== WINDOWS || first[2].type !== "(ss)") return null;
  const [entry, title] = first[2].value as [string, string];
  return { entry, title };
}

const written = (token: string) => ({ ...store, types: "ss", args: ["screencast", token] });

/** What the desktop wrote down of the share. */
async function pickedBy(portal: PortalSession, token: string): Promise<Picked | null> {
  const [, data] = await portal.call({ ...written(token), method: `${STORE}.Lookup`, gives: "a{sas}v" });
  return pickedIn(data as Variant);
}

/** The pictures in a stream of PNGs, one after another. Each is 8 bytes and then chunks, of which `IEND` is the last. */
export async function* pngs(stream: Readable): AsyncGenerator<Buffer> {
  const take = async (size: number): Promise<Buffer | null> => {
    for (;;) {
      const got = stream.read(size) as Buffer | null;
      if (got) return got.length === size ? got : null;
      if (stream.readableEnded || stream.destroyed) return null;
      const waits = new AbortController();
      const more = ["readable", "end", "close"].map((event) => once(stream, event, { signal: waits.signal }));
      await Promise.race(more).finally(() => waits.abort());
    }
  };
  for (let start = await take(8); start; start = await take(8)) {
    const all = [start];
    for (let last = false; !last; ) {
      const head = await take(8);
      const rest = head && (await take(head.readUInt32BE(0) + 4));
      if (!rest) return;
      all.push(head, rest);
      last = head.toString("latin1", 4) === "IEND";
    }
    yield Buffer.concat(all);
  }
}

/** GNOME sends the first picture at once. */
const FIRST_MS = 10_000;

/** GStreamer reads the desktop's stream: GNOME's own screen recorder needs the same parts of it. */
async function record(node: number, env: NodeJS.ProcessEnv, each: (png: Buffer) => void, over: AbortController) {
  const steps = [
    ["pipewiresrc", `path=${node}`],
    // The desktop itself then sends no more of them.
    ["video/x-raw,max-framerate=5/1"],
    ["videoconvert"],
    ["pngenc", "compression-level=1"],
    ["fdsink", "fd=1"],
  ];
  over.signal.throwIfAborted();
  const args = ["-q", ...steps.flatMap((step, i) => (i === 0 ? step : ["!", ...step]))];
  const gst = spawn("gst-launch-1.0", args, { env, stdio: ["ignore", "pipe", "pipe"] });
  over.signal.addEventListener("abort", () => gst.kill(), { once: true });
  let said = "";
  gst.stderr.on("data", (more: Buffer) => {
    said = (said + more.toString()).slice(-2000);
  });
  /** With what kept it from starting. */
  const ended = new Promise<Error | null>((resolve) => {
    gst.once("error", resolve);
    gst.once("close", () => resolve(null));
  });
  void ended.then(() => over.abort());
  const first = new Promise<void>((seen, failed) => {
    const all = async () => {
      for await (const png of pngs(gst.stdout)) {
        if (over.signal.aborted) break;
        each(png);
        seen();
      }
      const failure = await ended;
      throw failure ?? new Error(said.trim() || "it stopped");
    };
    // Once one has come this says nothing more: the share is just over.
    all().catch(failed);
  });
  const late = setTimeout(() => {
    said = `no picture came in ${FIRST_MS / 1000} seconds`;
    over.abort();
  }, FIRST_MS);
  await first
    .finally(() => clearTimeout(late))
    .catch((err: Error) => {
      throw new Error(
        `The picture needs GStreamer with its PipeWire part (gst-launch-1.0 and pipewiresrc), which didn't work: ${err.message}`,
      );
    });
}

/** Has the desktop ask the user for a window; null when they pick none. */
export async function shareWindow(
  address: string,
  env: NodeJS.ProcessEnv,
  onError: (err: unknown) => void,
): Promise<Share | null> {
  const portal = await PortalSession.connect(address, "org.freedesktop.portal.ScreenCast", APP_ID);
  const over = new AbortController();
  const end = () => over.abort();
  portal.lost.signal.addEventListener("abort", end, { once: true });
  let token: unknown;
  // MoonVane asks each time, so nothing has to stay written down. The portal writes it once more when it closes.
  const forget = async () => {
    if (typeof token === "string") await portal.call({ ...written(token), method: `${STORE}.Delete` });
  };
  over.signal.addEventListener("abort", () => void portal.end(forget).catch(onError), { once: true });
  try {
    const session = await portal.open(over.signal);
    const windows: Dict = [
      ["types", { type: "u", value: WINDOWS }],
      ["persist_mode", { type: "u", value: LASTING }],
    ];
    await portal.ask("SelectSources", "oa{sv}", [session], windows, over.signal);
    const given = await portal.ask("Start", "osa{sv}", [session, ""], [], over.signal);
    token = inDict(given, "restore_token");
    const [stream] = (inDict(given, "streams") ?? []) as [number, Dict][];
    if (!stream) throw new Error("The desktop gave no picture.");
    const picked = typeof token === "string" ? await pickedBy(portal, token) : null;
    return {
      picked,
      end,
      over: over.signal,
      pictures: (each) =>
        record(stream[0], env, (png) => each(`data:image/png;base64,${png.toString("base64")}`), over),
    };
  } catch (err) {
    end();
    if (err instanceof SaidNo) return null;
    throw err;
  }
}

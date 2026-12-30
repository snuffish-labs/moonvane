// A small client of D-Bus, by which Linux's accessibility service (AT-SPI) is asked (plan CU5). It calls methods and
// hears signals, and offers neither. See https://dbus.freedesktop.org/doc/dbus-specification.html.

import { once } from "node:events";
import { createConnection, type Socket } from "node:net";

/** A value of a variant (`v`), with its type. */
export interface Variant {
  type: string;
  value: unknown;
}

export interface Call {
  /** Whose object it is: a name on the bus. */
  to: string;
  path: string;
  /** The interface and the method, such as `org.a11y.atspi.Action.DoAction`. */
  method: string;
  /** The types of `args`, such as `si`. */
  types?: string;
  args?: readonly unknown[];
  /** The types of what it answers with: any other answer counts as none. */
  gives?: string;
}

/** What a program on the bus says without being asked. */
export interface Signal {
  path: string;
  /** The interface and the signal, such as `org.freedesktop.DBus.NameOwnerChanged`. */
  name: string;
  types: string;
  body: unknown[];
}

/** An answer that says it couldn't be done. */
export class DBusError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message || kind);
  }
}

/** The longest message the specification allows. */
const MOST_BYTES = 128 * 1024 * 1024;
/** An app that hangs doesn't answer. */
const PATIENCE = 5_000;

const ALIGN: Record<string, number> = { y: 1, g: 1, v: 1, n: 2, q: 2, i: 4, u: 4, b: 4, s: 4, o: 4, a: 4, h: 4 };
const alignOf = (type: string) => ALIGN[type[0] ?? ""] ?? 8;

/** The first whole type in `types`, such as `a(so)` of `a(so)u`. */
function firstType(types: string): string {
  const [first] = types;
  if (first === undefined) throw new Error("A type is missing.");
  if (first === "a") return `a${firstType(types.slice(1))}`;
  if (first !== "(" && first !== "{") return first;
  let depth = 0;
  for (const [i, c] of [...types].entries()) {
    if (c === "(" || c === "{") depth++;
    if (c === ")" || c === "}") depth--;
    if (depth === 0) return types.slice(0, i + 1);
  }
  throw new Error(`The type ${types} doesn't end.`);
}

export function typesIn(types: string): string[] {
  const all: string[] = [];
  for (let rest = types; rest; rest = rest.slice(all.at(-1)?.length)) all.push(firstType(rest));
  return all;
}

/** Puts values one after another, each where its type may start. */
class Writer {
  private bytes = Buffer.alloc(256);
  length = 0;

  private room(size: number, align: number): number {
    const at = Math.ceil(this.length / align) * align;
    if (at + size > this.bytes.length) {
      this.bytes = Buffer.concat([this.bytes, Buffer.alloc(Math.max(this.bytes.length, at + size))]);
    }
    this.length = at + size;
    return at;
  }

  /** Room for a value, from where it starts. Asked for before anything is written, as it can move all there is. */
  private at(size: number, align = size): Buffer {
    const start = this.room(size, align);
    return this.bytes.subarray(start);
  }

  align(to: number): void {
    this.room(0, to);
  }

  put(type: string, value: unknown): void {
    switch (type[0]) {
      case "y":
        this.at(1).writeUInt8(value as number);
        return;
      case "b":
        this.at(4).writeUInt32LE(value ? 1 : 0);
        return;
      case "i":
        this.at(4).writeInt32LE(value as number);
        return;
      case "u":
        this.at(4).writeUInt32LE(value as number);
        return;
      case "x":
        this.at(8).writeBigInt64LE(value as bigint);
        return;
      case "t":
        this.at(8).writeBigUInt64LE(value as bigint);
        return;
      case "d":
        this.at(8).writeDoubleLE(value as number);
        return;
      case "s":
      case "o": {
        const text = Buffer.from(value as string);
        this.put("u", text.length);
        text.copy(this.at(text.length + 1, 1));
        return;
      }
      case "g": {
        const text = Buffer.from(value as string);
        this.put("y", text.length);
        text.copy(this.at(text.length + 1, 1));
        return;
      }
      case "v": {
        const its = value as Variant;
        this.put("g", its.type);
        this.put(its.type, its.value);
        return;
      }
      case "a": {
        const at = this.room(4, 4);
        const each = type.slice(1);
        this.align(alignOf(each));
        const start = this.length;
        for (const one of value as unknown[]) this.put(each, one);
        this.bytes.writeUInt32LE(this.length - start, at);
        return;
      }
      case "(":
      case "{": {
        this.align(8);
        for (const [i, one] of typesIn(type.slice(1, -1)).entries()) this.put(one, (value as unknown[])[i]);
        return;
      }
      default:
        throw new Error(`MoonVane sends nothing of the type ${type}.`);
    }
  }

  done(): Buffer {
    return this.bytes.subarray(0, this.length);
  }
}

/** Takes the values out again. */
class Reader {
  at = 0;

  constructor(private readonly bytes: Buffer) {}

  private step(size: number, align: number): number {
    const at = Math.ceil(this.at / align) * align;
    if (at + size > this.bytes.length) throw new Error("The message ends too early.");
    this.at = at + size;
    return at;
  }

  align(to: number): void {
    this.step(0, to);
  }

  private text(size: number): string {
    const at = this.step(size + 1, 1);
    return this.bytes.toString("utf8", at, at + size);
  }

  get(type: string): unknown {
    const { bytes } = this;
    switch (type[0]) {
      case "y":
        return bytes.readUInt8(this.step(1, 1));
      case "b":
        return this.get("u") !== 0;
      case "n":
        return bytes.readInt16LE(this.step(2, 2));
      case "q":
        return bytes.readUInt16LE(this.step(2, 2));
      case "i":
        return bytes.readInt32LE(this.step(4, 4));
      case "u":
      case "h":
        return bytes.readUInt32LE(this.step(4, 4));
      case "x":
        return bytes.readBigInt64LE(this.step(8, 8));
      case "t":
        return bytes.readBigUInt64LE(this.step(8, 8));
      case "d":
        return bytes.readDoubleLE(this.step(8, 8));
      case "s":
      case "o":
        return this.text(this.get("u") as number);
      case "g":
        return this.text(this.get("y") as number);
      case "v": {
        const its = this.get("g") as string;
        return { type: its, value: this.get(its) } satisfies Variant;
      }
      case "a": {
        const size = this.get("u") as number;
        const each = type.slice(1);
        this.align(alignOf(each));
        const end = this.at + size;
        const all: unknown[] = [];
        while (this.at < end) all.push(this.get(each));
        return all;
      }
      case "(":
      case "{":
        this.align(8);
        return typesIn(type.slice(1, -1)).map((one) => this.get(one));
      default:
        throw new Error(`There is no type ${type}.`);
    }
  }
}

const LITTLE = "l".charCodeAt(0);
const CALL = 1;
const ANSWER = 2;
const FAILED = 3;
const SIGNAL = 4;
/** The fields of a message's head, by their numbers. */
const [PATH, INTERFACE, MEMBER, ERROR_NAME, REPLY_TO, TO, , TYPES] = [1, 2, 3, 4, 5, 6, 7, 8];

export interface Message {
  kind: number;
  serial: number;
  fields: Map<number, unknown>;
  body: unknown[];
}

export function messageOf(
  kind: number,
  serial: number,
  fields: [number, Variant][],
  types: string,
  args: readonly unknown[],
): Buffer {
  const body = new Writer();
  for (const [i, type] of typesIn(types).entries()) body.put(type, args[i]);
  const head = new Writer();
  for (const byte of [LITTLE, kind, 0, 1]) head.put("y", byte);
  head.put("u", body.length);
  head.put("u", serial);
  head.put("a(yv)", types ? [...fields, [TYPES, { type: "g", value: types }]] : fields);
  head.align(8);
  return Buffer.concat([head.done(), body.done()]);
}

/** The first message in `bytes` and how long it is; null while it isn't whole. */
export function readMessage(bytes: Buffer): { message: Message; size: number } | null {
  if (bytes.length < 16) return null;
  // Every computer that MoonVane runs on writes numbers this way round, and so do the apps on it.
  if (bytes[0] !== LITTLE) throw new Error("The message isn't little-endian.");
  const lengthAt = (at: number) => bytes.readUInt32LE(at);
  const start = Math.ceil((16 + lengthAt(12)) / 8) * 8;
  const size = start + lengthAt(4);
  if (size > MOST_BYTES) throw new Error("The message is too long.");
  if (bytes.length < size) return null;
  const head = new Reader(bytes.subarray(0, start));
  head.at = 12;
  const fields = new Map((head.get("a(yv)") as [number, Variant][]).map(([field, { value }]) => [field, value]));
  const body = new Reader(bytes.subarray(start, size));
  const values = typesIn((fields.get(TYPES) as string | undefined) ?? "").map((type) => body.get(type));
  return { message: { kind: bytes.readUInt8(1), serial: lengthAt(8), fields, body: values }, size };
}

/** Where a bus listens, from an address such as `unix:path=/run/user/1000/bus,guid=…`. */
export function socketOf(address: string): string {
  for (const one of address.split(";")) {
    const [, kind, rest = ""] = /^(\w+):(.*)$/.exec(one) ?? [];
    if (kind !== "unix") continue;
    const parts = new Map(rest.split(",").map((part) => part.split("=", 2) as [string, string]));
    const path = parts.get("path");
    if (path) return decodeURIComponent(path);
    const abstract = parts.get("abstract");
    if (abstract) return `\0${decodeURIComponent(abstract)}`;
  }
  throw new Error(`MoonVane can't reach a bus at ${JSON.stringify(address)}.`);
}

interface Waiting {
  gives: string;
  done: (body: unknown[]) => void;
  failed: (err: Error) => void;
}

/** A connection to one bus. */
export class Bus {
  private readonly waiting = new Map<number, Waiting>();
  private serial = 0;
  /** Its own name on the bus, such as `:1.42`. */
  name = "";
  /** Takes each signal that comes. The bus sends only those that an `AddMatch` asked for. */
  heard: ((signal: Signal) => void) | null = null;
  /** Resolves when the connection is over, however it ended. */
  readonly gone: Promise<void>;

  private constructor(
    private readonly socket: Socket,
    private readonly patience: number,
  ) {
    this.gone = new Promise((resolve) => socket.once("close", () => resolve()));
  }

  static async connect(address: string, patience = PATIENCE): Promise<Bus> {
    const socket = createConnection(socketOf(address));
    try {
      await once(socket, "connect", { signal: AbortSignal.timeout(patience) });
      const uid = Buffer.from(String(process.getuid?.())).toString("hex");
      socket.write(`\0AUTH EXTERNAL ${uid}\r\n`);
      const [said] = (await once(socket, "data", { signal: AbortSignal.timeout(patience) })) as [Buffer];
      if (!said.toString("latin1").startsWith("OK ")) throw new Error("The bus doesn't let MoonVane in.");
      socket.write("BEGIN\r\n");
    } catch (err) {
      socket.destroy();
      throw err;
    }
    const bus = new Bus(socket, patience);
    bus.listen();
    const names = { to: "org.freedesktop.DBus", path: "/org/freedesktop/DBus" };
    try {
      const [name] = await bus.call({ ...names, method: "org.freedesktop.DBus.Hello", gives: "s" });
      bus.name = name as string;
    } catch (err) {
      bus.close();
      throw err;
    }
    return bus;
  }

  get closed(): boolean {
    return this.socket.destroyed;
  }

  close(): void {
    this.socket.destroy();
  }

  /** What the method answers with. */
  async call({ to, path, method, types = "", args = [], gives = "" }: Call): Promise<unknown[]> {
    if (this.closed) throw new Error("The connection to the bus is closed.");
    const serial = ++this.serial;
    const dot = method.lastIndexOf(".");
    const fields: [number, Variant][] = [
      [PATH, { type: "o", value: path }],
      [INTERFACE, { type: "s", value: method.slice(0, dot) }],
      [MEMBER, { type: "s", value: method.slice(dot + 1) }],
      [TO, { type: "s", value: to }],
    ];
    let hangs: NodeJS.Timeout | undefined;
    try {
      return await new Promise<unknown[]>((done, failed) => {
        this.waiting.set(serial, { gives, done, failed });
        hangs = setTimeout(
          () => failed(new DBusError("org.freedesktop.DBus.Error.NoReply", "It doesn't answer.")),
          this.patience,
        );
        this.socket.write(messageOf(CALL, serial, fields, types, args));
      });
    } finally {
      clearTimeout(hangs);
      this.waiting.delete(serial);
    }
  }

  private listen(): void {
    let why = new Error("The connection to the bus is closed.");
    let rest: Buffer = Buffer.alloc(0);
    this.socket.on("error", (err) => {
      why = err;
    });
    this.socket.on("close", () => {
      for (const { failed } of this.waiting.values()) failed(why);
    });
    this.socket.on("data", (more: Buffer) => {
      rest = Buffer.concat([rest, more]);
      try {
        for (let next = readMessage(rest); next; next = readMessage(rest)) {
          rest = rest.subarray(next.size);
          this.take(next.message);
        }
      } catch (err) {
        this.socket.destroy(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  private take({ kind, fields, body }: Message): void {
    if (kind === SIGNAL) {
      const [path, on, member] = [PATH, INTERFACE, MEMBER].map((field) => String(fields.get(field)));
      this.heard?.({ path: path ?? "", name: `${on}.${member}`, types: String(fields.get(TYPES) ?? ""), body });
      return;
    }
    const its = this.waiting.get(fields.get(REPLY_TO) as number);
    if (kind === ANSWER) {
      const types = String(fields.get(TYPES) ?? "");
      if (types === its?.gives) its.done(body);
      else
        its?.failed(
          new DBusError("org.freedesktop.DBus.Error.InvalidSignature", `It answered with ${types || "nothing"}.`),
        );
    }
    if (kind === FAILED)
      its?.failed(new DBusError(String(fields.get(ERROR_NAME)), typeof body[0] === "string" ? body[0] : ""));
  }
}

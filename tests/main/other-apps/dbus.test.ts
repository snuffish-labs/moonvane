import { afterEach, expect, it } from "vitest";
import { Bus, DBusError, messageOf, readMessage, socketOf, typesIn } from "../../../src/main/other-apps/dbus.js";
import { type Asked, fakeBus } from "../../helpers/fake-bus.js";

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

async function setUp(says: Parameters<typeof fakeBus>[0], patience?: number) {
  const bus = await fakeBus(says);
  const client = await Bus.connect(bus.address, patience);
  closing.push(() => client.close(), bus.close);
  return { bus, client };
}
const call = { to: "org.test.App", path: "/a", method: "org.test.Its.Do" };

it("writes a call byte for byte as the specification says", () => {
  // `Hello`, as dbus-daemon's own tools send it.
  const hello = messageOf(
    1,
    1,
    [
      [1, { type: "o", value: "/org/freedesktop/DBus" }],
      [3, { type: "s", value: "Hello" }],
    ],
    "",
    [],
  );
  expect(hello.toString("latin1")).toBe(
    "l\x01\x00\x01\x00\x00\x00\x00\x01\x00\x00\x00\x2e\x00\x00\x00" +
      "\x01\x01o\x00\x15\x00\x00\x00/org/freedesktop/DBus\x00\x00\x00" +
      "\x03\x01s\x00\x05\x00\x00\x00Hello\x00\x00\x00",
  );
});

it("splits types at their brackets", () => {
  expect(typesIn("a(so)ua{sv}(i(ss))v")).toEqual(["a(so)", "u", "a{sv}", "(i(ss))", "v"]);
});

it("reads back what it writes, each value where its type may start", () => {
  const values = [true, "åäö 😀", [["a", -1]], [], { type: "d", value: 1.5 }, 7];
  const bytes = messageOf(2, 3, [], "bsa(si)a(so)vu", values);
  expect(readMessage(bytes)?.message.body).toEqual(values);
  expect(readMessage(bytes.subarray(0, -1))).toBeNull();
});

it("finds a bus by its path or its abstract name", () => {
  expect(socketOf("tcp:host=a;unix:path=/run/a%20b/bus,guid=1")).toBe("/run/a b/bus");
  expect(socketOf("unix:abstract=/tmp/dbus-1")).toBe("\0/tmp/dbus-1");
  expect(() => socketOf("tcp:host=a")).toThrow("can't reach a bus");
});

it("gives each call its own answer, also when they come at once", async () => {
  const asked: Asked[] = [];
  const { client } = await setUp((its) => {
    asked.push(its);
    return ["s", `${its.args[0]}!`];
  });
  const long = "x".repeat(5_000);
  const answers = ["a", long, "c"].map((word) => client.call({ ...call, types: "s", args: [word], gives: "s" }));
  expect(await Promise.all(answers)).toEqual([["a!"], [`${long}!`], ["c!"]]);
  expect(asked[0]).toEqual({ ...call, args: ["a"] });
});

it("says why a call failed, and takes no answer of another type", async () => {
  const { client } = await setUp(({ args }) => {
    if (args[0] === "no") throw Object.assign(new Error("Not here."), { name: "org.test.No" });
    return ["u", 5];
  });
  const failed = await client.call({ ...call, types: "s", args: ["no"] }).catch((err: unknown) => err);
  expect(failed).toBeInstanceOf(DBusError);
  expect(failed).toMatchObject({ kind: "org.test.No", message: "Not here." });
  await expect(client.call({ ...call, types: "s", args: ["yes"], gives: "s" })).rejects.toThrow("answered with u");
});

it("gives up on a program that doesn't answer, and on a bus that is gone", async () => {
  const { bus, client } = await setUp(() => "nothing", 200);
  await expect(client.call(call)).rejects.toMatchObject({ kind: "org.freedesktop.DBus.Error.NoReply" });
  const waits = client.call(call);
  bus.drop();
  await expect(waits).rejects.toThrow(/closed|ECONNRESET/);
  expect(client.closed).toBe(true);
});

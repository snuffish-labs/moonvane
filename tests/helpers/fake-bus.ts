import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { messageOf, readMessage } from "../../src/main/other-apps/dbus.js";

/** What was asked: whose object, which one, and the method with its arguments. */
export interface Asked {
  to: string;
  path: string;
  method: string;
  args: unknown[];
}
/** The types of an answer, and what it holds. */
type Says = [types: string, ...values: unknown[]];

/** A D-Bus bus on a real socket; only the programs on it are played, by `says`. What that throws is their error. */
export async function fakeBus(says: (asked: Asked) => Says | "nothing") {
  const folder = mkdtempSync(join(tmpdir(), "bus-"));
  const sockets = new Set<Socket>();
  const answer = (socket: Socket, whole: Buffer): Buffer => {
    const next = readMessage(whole);
    if (!next) return whole;
    const { serial, fields, body } = next.message;
    const method = `${fields.get(2)}.${fields.get(3)}`;
    const reply: [number, { type: string; value: unknown }] = [5, { type: "u", value: serial }];
    try {
      const its = { to: String(fields.get(6)), path: String(fields.get(1)), method, args: body };
      const said = method === "org.freedesktop.DBus.Hello" ? (["s", ":1.9"] as Says) : says(its);
      if (said !== "nothing") socket.write(messageOf(2, 1, [reply], said[0], said.slice(1)));
    } catch (err) {
      const { name, message } = err as Error;
      socket.write(messageOf(3, 1, [reply, [4, { type: "s", value: name }]], "s", [message]));
    }
    return answer(socket, whole.subarray(next.size));
  };
  const server = createServer((socket) => {
    sockets.add(socket);
    let rest: Buffer | null = null;
    socket.on("data", (more: Buffer) => {
      const text = more.toString("latin1");
      if (rest) rest = answer(socket, Buffer.concat([rest, more]));
      else if (text.startsWith("\0AUTH EXTERNAL")) socket.write("OK 1234\r\n");
      else if (text.startsWith("BEGIN\r\n")) rest = answer(socket, more.subarray("BEGIN\r\n".length));
    });
  });
  await new Promise<void>((resolve) => server.listen(join(folder, "bus"), resolve));
  return {
    address: `unix:path=${join(folder, "bus")},guid=1234`,
    /** A signal, to every connection. */
    signal: (path: string, name: string, types: string, ...values: unknown[]) => {
      const dot = name.lastIndexOf(".");
      const of: [number, { type: string; value: unknown }][] = [
        [1, { type: "o", value: path }],
        [2, { type: "s", value: name.slice(0, dot) }],
        [3, { type: "s", value: name.slice(dot + 1) }],
      ];
      for (const socket of sockets) if (!socket.destroyed) socket.write(messageOf(4, 1, of, types, values));
    },
    /** Every program on it goes, as when the user signs out. */
    drop: () => {
      for (const socket of sockets) socket.destroy();
    },
    close: () => {
      for (const socket of sockets) socket.destroy();
      server.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

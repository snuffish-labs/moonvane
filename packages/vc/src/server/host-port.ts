import type { HostMsg, MainMsg } from "@kladler/core/protocol";
import type { Client, Hub } from "./session/hub.js";
import type { ServerMsg } from "../shared/protocol.js";

/** The parent port of an Electron utilityProcess (`process.parentPort`), or a test's stand-in. */
export type HostPort = {
  postMessage(msg: HostMsg): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
};

/** The card messages of the Hub's stream, as Klådler's main process reads them; null for the rest. */
function hostMsgOf(msg: ServerMsg): HostMsg | null {
  if (msg.type === "hello") return { type: "cards", cards: msg.cards };
  if (msg.type === "card") return { type: "card", card: msg.card };
  if (msg.type === "card-closed") return { type: "card-closed", id: msg.id };
  return null;
}

/** A message from main, checked where it enters; null when it is not an answer. */
function mainMsgOf(data: unknown): MainMsg | null {
  if (typeof data !== "object" || data === null) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== "answer" || typeof m.id !== "string" || typeof m.answer !== "object" || m.answer === null) return null;
  return { type: "answer", id: m.id, answer: m.answer as MainMsg["answer"] };
}

/**
 * Klådler's main process as one more tab of the Hub (plan 0d2), over the port of the utilityProcess it runs in.
 * Main gets the open cards and answers them from notifications; as a tab it keeps cards alive while the window is
 * hidden or closed. The card broker checks each answer, as it does a browser tab's.
 */
export function connectHostPort(hub: Hub, port: HostPort): void {
  const client: Client = {
    send: (msg) => {
      const out = hostMsgOf(msg);
      if (out) port.postMessage(out);
    },
  };
  hub.connect(client);
  port.on("message", (e) => {
    const msg = mainMsgOf(e.data);
    if (msg) hub.handle(client, msg);
    else process.stderr.write(`vc: ignored a message from Klådler that is not an answer: ${JSON.stringify(e.data).slice(0, 200)}\n`);
  });
}

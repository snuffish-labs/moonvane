import { answerMsgOf, type HostMsg, type WaitingScreen } from "@kladler/core/protocol";
import { CAPS, type ScreenCard, type ServerMsg } from "../shared/protocol.js";
import { writeStderr } from "./cli/lifecycle.js";
import type { Client, Hub } from "./session/hub.js";

/** A port Klådler's main process hands the session for its window (Electron's MessagePortMain), or a test's stand-in. */
export type TabPort = {
  postMessage(text: string): void;
  on(event: "message", fn: (e: { data: unknown }) => void): unknown;
  on(event: "close", fn: () => void): unknown;
  start(): void;
};

/** The parent port of an Electron utilityProcess (`process.parentPort`), or a per-session MessagePort in `--pool`. */
export type HostPort = {
  postMessage(msg: HostMsg): void;
  on(event: "message", fn: (e: { data: unknown; ports?: TabPort[] }) => void): unknown;
  start?: () => void;
  close?: () => void;
};

/** A screen that waits for the user, as Needs you lists it; null for one shown without waiting (no asker). */
function waitingOf(card: ScreenCard): WaitingScreen | null {
  if (!card.asker) return null;
  const { kind, label } = card.asker;
  return {
    id: card.id,
    file: card.file,
    asker: kind === "main" ? "Main" : `Subagent${label ? ` · ${label}` : ""}`,
    confidence: card.confidence ?? null,
    openedAt: card.openedAt ?? Date.now(),
  };
}

/**
 * The messages of the Hub's stream that Klådler's main process reads: cards, the screens that wait for the user, the
 * session's id and the start and end of each turn (the session turning busy, then idle); none for the rest.
 */
function hostMsgsOf(msg: ServerMsg): HostMsg[] {
  switch (msg.type) {
    case "hello":
      return [
        { type: "cards", cards: msg.cards },
        { type: "screens", screens: msg.openScreens.flatMap((c) => waitingOf(c) ?? []) },
      ];
    case "context":
      return msg.context.sessionId ? [{ type: "session", id: msg.context.sessionId }] : [];
    case "card":
      return [{ type: "card", card: msg.card }];
    case "card-closed":
      return [{ type: "card-closed", id: msg.id, ...(msg.outcome ? { outcome: msg.outcome } : {}) }];
    // A screen updated in place comes again: main keeps the first.
    case "screen": {
      const screen = waitingOf(msg.screen);
      return screen ? [{ type: "screen", screen }] : [];
    }
    case "screen-closed":
      return [
        { type: "screen-closed", id: msg.id, outcome: { status: msg.status, choices: msg.outcome?.choices ?? [] } },
      ];
    case "busy":
      return [{ type: msg.busy ? "turn" : "idle" }];
    default:
      return [];
  }
}

/** True for main's `plan` message: the session runs a phase of a plan (HO4d). */
function isPlan(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as Record<string, unknown>).type === "plan";
}

/** True for main's `tab` message, whose port then becomes a tab of the Hub. */
function isTab(data: unknown): boolean {
  return typeof data === "object" && data !== null && (data as Record<string, unknown>).type === "tab";
}

/**
 * Klådler's window as a tab of the Hub (plan 0d3), over a port from main instead of a WebSocket: the same messages
 * as the socket's, as JSON text, checked by the Hub as a socket's are. The tab leaves when the window's end closes.
 */
export function connectTab(hub: Hub, port: TabPort): void {
  const client: Client = { send: (msg) => port.postMessage(JSON.stringify(msg)) };
  hub.connect(client);
  port.on("message", (e) => {
    const text = String(e.data);
    if (text.length > CAPS.tabMessage) {
      client.send({ type: "error", message: `A message over ${CAPS.tabMessage} characters was refused.` });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      writeStderr(`vc: ignored a message from Klådler's window that is not JSON: ${text.slice(0, 200)}\n`);
      return;
    }
    try {
      hub.handle(client, parsed);
    } catch (err) {
      client.send({ type: "error", message: (err as Error).message });
    }
  });
  port.on("close", () => hub.disconnect(client));
  port.start();
}

/**
 * Klådler's main process as one more tab of the Hub (plan 0d2), over the port of the utilityProcess it runs in.
 * Main gets the open cards and answers them from notifications; as a tab it keeps cards alive while the window is
 * hidden or closed. The card broker checks each answer, as it does a browser tab's.
 */
export function connectHostPort(hub: Hub, port: HostPort, onPlan: () => void): void {
  // The session's cost so far, as last told to main. It only drops when a new agent starts from nothing.
  let reported = 0;
  const client: Client = {
    send: (msg) => {
      for (const out of hostMsgsOf(msg)) port.postMessage(out);
      if (msg.type !== "usage" || msg.usage.costUsd === reported) return;
      const usd = msg.usage.costUsd > reported ? msg.usage.costUsd - reported : msg.usage.costUsd;
      reported = msg.usage.costUsd;
      if (usd > 0) port.postMessage({ type: "spent", usd });
    },
  };
  hub.connect(client);
  port.on("message", (e) => {
    const tab = isTab(e.data) ? e.ports?.[0] : undefined;
    const msg = answerMsgOf(e.data);
    if (tab) connectTab(hub, tab);
    else if (msg) hub.handle(client, msg);
    else if (isPlan(e.data)) onPlan();
    else
      writeStderr(
        `vc: ignored a message from Klådler that is not an answer or a tab: ${JSON.stringify(e.data).slice(0, 200)}\n`,
      );
  });
  port.postMessage({ type: "ready" });
}

/**
 * The folders the user trusted for good (plan M2, S3), as Klådler's main process passes them in `KLADLER_TRUSTED`: a
 * JSON object of folder to settings fingerprint. None when unset; anything else is a bug in main and throws.
 */
export function rememberedTrustOf(env: string | undefined): Map<string, string> {
  if (env === undefined) return new Map();
  const data: unknown = JSON.parse(env);
  if (typeof data !== "object" || data === null || Array.isArray(data))
    throw new Error("KLADLER_TRUSTED is not an object");
  const entries = Object.entries(data);
  if (entries.some(([, v]) => typeof v !== "string"))
    throw new Error("KLADLER_TRUSTED holds a fingerprint that isn't text");
  return new Map(entries as [string, string][]);
}

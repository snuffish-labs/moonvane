import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { Entry } from "../../shared/cards.js";
import type { MoonVaneBridge } from "../../shared/ipc.js";
import type { KeyMap } from "../../shared/key-map.js";
import type { Workspace } from "../../shared/workspaces.js";
import type { BridgeData } from "./bridge.js";

/** What a demonstration starts from. */
export type Start = {
  data: BridgeData;
  /** The keys it runs with, where it changes one, which then has to be free; without, those you have. */
  keys?: KeyMap;
  /** The clock it runs on, in ms since the epoch, for data made for a time of the day; without, the real one. */
  at?: number;
  /** Gives the example's bridge answers of its own, where the example should do what main would and not refuse. */
  answers?: (bridge: MoonVaneBridge) => void;
  /** Shows another page in place of the window: the one a phone gets. */
  page?: () => Promise<void>;
  /** What can happen from outside the window, by the name a step has for it. */
  happens?: Record<string, () => void>;
};

/** Has the page's clock say `at` now, and go on from there. */
export function setClock(at: number): void {
  const RealDate = Date;
  const ahead = at - RealDate.now();
  const now = () => RealDate.now() + ahead;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args) => Reflect.construct(target, args.length === 0 ? [now()] : args),
    apply: () => new RealDate(now()).toString(),
    get: (target, key) => (key === "now" ? now : Reflect.get(target, key)),
  });
}

/** What the example's bridge lets a start tell the window, as main would. */
const told = window as unknown as {
  /** What a session says next, by its id. */
  say: (message: unknown, session: string) => void;
  /** All that waits on the user from now on. */
  queue: (now: Entry[]) => void;
  /** The sessions there are from now on. */
  list: (now: SessionInfo[]) => void;
  /** The sidebar's workspaces from now on. */
  arrange: (now: Workspace[]) => void;
};
export const say = (session: string, ...messages: unknown[]) => {
  for (const message of messages) told.say(message, session);
};
export const queue = (now: Entry[]) => told.queue(now);
export const list = (now: SessionInfo[]) => told.list(now);
export const arrange = (now: Workspace[]) => told.arrange(now);

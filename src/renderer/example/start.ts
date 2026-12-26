import type { BridgeData } from "./bridge.js";

/** What a demonstration starts from. */
export type Start = {
  data: BridgeData;
  /** The clock it runs on, in ms since the epoch, for data made for a time of the day; without, the real one. */
  at?: number;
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

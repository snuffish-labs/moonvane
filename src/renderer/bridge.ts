import type { MoonVaneBridge } from "../ipc.js";

declare global {
  interface Window {
    moonvane: MoonVaneBridge;
  }
}

/** What the preload gives the page (src/preload.cts), typed in src/ipc.ts. */
export const bridge = (): MoonVaneBridge => window.moonvane;

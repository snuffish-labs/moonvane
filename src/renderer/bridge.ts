import type { MoonVaneBridge } from "../shared/ipc.js";

declare global {
  interface Window {
    moonvane: MoonVaneBridge;
  }
}

/** What the preload gives the page (src/preload/preload.cts), typed in src/shared/ipc.ts. */
export const bridge = (): MoonVaneBridge => window.moonvane;

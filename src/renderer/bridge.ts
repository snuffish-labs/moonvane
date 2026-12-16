import type { KladlerBridge } from "../ipc.js";

declare global {
  interface Window {
    kladler: KladlerBridge;
  }
}

/** What the preload gives the page (src/preload.cts), typed in src/ipc.ts. */
export const bridge = (): KladlerBridge => window.kladler;

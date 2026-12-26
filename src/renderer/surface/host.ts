import { createContext, useContext } from "react";
import type { MoonVaneBridge } from "../../shared/ipc.js";

/** What a surface asks of the app that draws it. */
export type SurfaceHost = Pick<MoonVaneBridge, "saveTemplate" | "onDrawingEnded">;

export const SurfaceHostContext = createContext<SurfaceHost | null>(null);

/** Throws without a host: a drawing that never hears it was ended would look as if it still ran. */
export function useSurfaceHost(): SurfaceHost {
  const host = useContext(SurfaceHostContext);
  if (!host) throw new Error("This surface needs the app, and no SurfaceHostContext is above it.");
  return host;
}

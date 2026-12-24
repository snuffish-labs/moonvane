import { moved, type Route, START, type To } from "../../src/renderer/window/route.js";

/** The route of a window that went to `to` first. */
export const routeTo = (to: To): Route => moved(START, to);
/** The route on session `id`, with `over` over its chat. */
export const onSession = (id: string, over: "review" | "pull" | null = null): Route =>
  routeTo({ view: "session", id, over });

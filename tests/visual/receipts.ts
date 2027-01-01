import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import { SURFACE_EVENTS } from "../../src/renderer/session/surface-store.js";
import { now } from "./compare-data.js";

/** The CT boards' panel, drawn from the parts a surface has: what a receipt was, and is. */
const receiptsSurface =
  parseAndValidateSurface(`surface "receipt" title="Receipt, before and after" slot=stage wait=true {
  recommend "after" confidence=high why="The lines add up to what the card was charged." cost="Two lines each give up one öre."
  options layout=columns {
    option "before" title="Before" {
      text "Ethiopia, 250 g: 79.98"
      text "Total: 279.92"
    }
    option "after" title="After" {
      text "Ethiopia, 250 g: 79.97"
      text "Total: 279.90"
    }
  }
}`).surface;
if (!receiptsSurface) throw new Error("The CT boards' surface doesn't parse");

/** What a session says as it opens that panel. */
export const receipts = {
  type: "chunk",
  chunk: {
    type: "CUSTOM",
    name: SURFACE_EVENTS.OPEN,
    timestamp: now,
    value: {
      id: "receipt",
      rev: 1,
      surface: receiptsSurface,
      summary: extractSurfaceSummary(receiptsSurface),
      data: {},
      asker: { kind: "main" },
      openedAt: now,
    },
  },
};

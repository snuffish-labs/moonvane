import type { Span } from "../../shared/performance.js";

/** Where you are in Performance. */
export type PerformanceAt = {
  span: Span;
  /** The time the line stands at; null for now, which it follows. */
  at: number | null;
  /** The row picked last, by its key. */
  picked: string | null;
  /** The row that is open to its processes. */
  open: string | null;
  /** The lanes show memory in place of CPU. */
  memory: boolean;
};
export const PERFORMANCE_START: PerformanceAt = {
  span: "10 minutes",
  at: null,
  picked: null,
  open: null,
  memory: false,
};

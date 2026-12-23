// Who wrote a message that stands where yours do but isn't yours (decision 0073). Pure.

import { SAID_FLAG, type SaidBy } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";

/** Who wrote it; undefined for a message of yours. */
export const saidBy = (m: UIMessage): SaidBy | undefined => m.metadata?.[SAID_FLAG] as SaidBy | undefined;

export const writerName = (by: SaidBy): string => (by.who === "coordinator" ? "Coordinator" : "MoonVane");

/** `Coordinator · brief`. */
export const signature = (by: SaidBy): string => `${writerName(by)} · ${by.label}`;

import { createContext } from "react";

/** Reads a changed picture's bytes, in base64, by its blob id; null where the diffs shown have no repository behind them. */
export const ReadImage = createContext<((blob: string) => Promise<string>) | null>(null);

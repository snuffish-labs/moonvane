// Reads all that a call gave back: a long output's middle never reaches the chat.

import { createContext, useContext, useEffect, useState } from "react";
import { errorText } from "../error-text.js";
import { isCut } from "./step-detail.js";

/** Reads one call's whole output by its id; null where Claude Code has no result of it. No reader without a session. */
export const OutputsContext = createContext<((call: string) => Promise<string | null>) | null>(null);

/** A call that just ended can be in the chat a moment before Claude Code has kept it. */
const RETRIES = 3;
const REST = 1000;

type Reading = { state: "reading" | "gone" } | { state: "read"; all: string } | { state: "failed"; why: string };

/** All that `call` gave back, read once it is asked for, or what the chat has of it with why it isn't all. */
export function useWholeOutput(call: string, output: string): { output: string; cut: string | null; failed: boolean } {
  const read = useContext(OutputsContext);
  const [reading, setReading] = useState<Reading>({ state: "reading" });
  const wants = isCut(output);
  useEffect(() => {
    if (!wants || !read) return;
    let off = false;
    const now = (next: Reading) => !off && setReading(next);
    setReading({ state: "reading" });
    let again: ReturnType<typeof setTimeout> | undefined;
    const ask = (more: number) =>
      read(call).then(
        (all) => {
          if (all !== null) now({ state: "read", all });
          else if (more === 0) now({ state: "gone" });
          else if (!off) again = setTimeout(() => void ask(more - 1), REST);
        },
        (err: unknown) => now({ state: "failed", why: errorText(err) }),
      );
    void ask(RETRIES);
    return () => {
      off = true;
      clearTimeout(again);
    };
  }, [read, call, wants]);
  if (!wants) return { output, cut: null, failed: false };
  if (!read) return { output, cut: "Its middle is left out.", failed: false };
  if (reading.state === "read") return { output: reading.all, cut: null, failed: false };
  const cut = {
    reading: "Its middle is left out. Reading all of it…",
    gone: "Its middle is left out: Claude Code hasn't kept all of it.",
    failed: `Its middle is left out, and reading all of it failed: ${reading.state === "failed" ? reading.why : ""}`,
  }[reading.state];
  return { output, cut, failed: reading.state === "failed" };
}

// Allow-listed host action dispatcher for DSL surfaces: open-file, open-review, copy and refresh.

import { type JsonValue, splitPathLine } from "@moonvane/dsl";
import { errorText } from "../error-text.js";
import type { HostActionVerb } from "../surface/primitives.js";

export type HostActionHandlers = {
  /** Opens a session-relative file in the user's editor (guarded by main's KnownFolders). */
  onOpenFile?: (path: string, line: number | null) => Promise<void> | void;
  /** Switches the session to its native Review diff tab. */
  onReview?: () => void;
  /** Asks the session host to read the surface's feeds now. */
  onRefresh?: (surfaceId: string) => void;
  /** Copies text to the clipboard; defaults to navigator.clipboard.writeText. */
  copyText?: (text: string) => Promise<void> | void;
  /** Surfaces any action error to the session banner without throwing. */
  onError?: (message: string) => void;
};

function defaultCopyText(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    return navigator.clipboard.writeText(text);
  }
  return Promise.reject(new Error("Clipboard is unavailable"));
}

function handleResult(result: Promise<void> | void, label: string, onError?: (msg: string) => void): void {
  if (result && typeof (result as Promise<void>).catch === "function") {
    (result as Promise<void>).catch((err: unknown) => {
      const detail = errorText(err);
      onError?.(`${label}: ${detail}`);
    });
  }
}

function runOpenFile(args: JsonValue[], handlers: HostActionHandlers): void {
  const rawPath = args[0];
  if (typeof rawPath !== "string" || rawPath.trim().length === 0) {
    handlers.onError?.("open-file requires a file path");
    return;
  }
  const rawLine = args[1];
  const named = splitPathLine(rawPath);
  const line = typeof rawLine === "number" && Number.isInteger(rawLine) && rawLine > 0 ? rawLine : named.line;
  if (!handlers.onOpenFile) {
    handlers.onError?.(`Cannot open ${rawPath}: editor action is unavailable`);
    return;
  }
  handleResult(handlers.onOpenFile(named.path, line), `Couldn't open ${rawPath}`, handlers.onError);
}

function runCopy(args: JsonValue[], handlers: HostActionHandlers): void {
  const rawText = args[0];
  const text = typeof rawText === "string" ? rawText : rawText === undefined ? "" : JSON.stringify(rawText);
  const copy = handlers.copyText ?? defaultCopyText;
  handleResult(copy(text), "Couldn't copy text", handlers.onError);
}

/** Dispatches one of the allow-listed host actions emitted by a DSL surface. */
export function dispatchHostAction(verb: HostActionVerb, args: JsonValue[], handlers: HostActionHandlers): void {
  if (verb === "open-review") handlers.onReview?.();
  else if (verb === "open-file") runOpenFile(args, handlers);
  else if (verb === "copy") runCopy(args, handlers);
  else if (verb === "refresh" && typeof args[0] === "string") handlers.onRefresh?.(args[0]);
}

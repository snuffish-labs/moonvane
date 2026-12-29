import type { FileDiff } from "@moonvane/core";
import type { Editors } from "./ipc.js";

/**
 * A file that changed since one of your messages, for *Rewind to here* (LD11). `outside`: also while Claude did nothing
 * in the session, so by you, a command that runs on or another session, which `editors` names where one did.
 */
export type FileSince = Pick<FileDiff, "path" | "oldPath" | "status" | "added" | "removed" | "binary"> & {
  outside: boolean;
  editors?: Editors;
};

/** What changed in a session's folder since a message. `seen` names the folder as this was read. */
export type FilesSince = { files: FileSince[]; seen: string };

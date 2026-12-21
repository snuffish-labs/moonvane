import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import { type DslNode, type JsonObject, printSurface } from "@moonvane/dsl";

/**
 * What a session is sent to show a surface from somewhere else again, as one of its own it can patch and revise.
 * Throws for a surface too large for one message, before any session is started for it.
 */
export function reopenMessage(surface: DslNode, data: JsonObject): string {
  const source = printSurface(surface, data);
  // A surface can hold Markdown of its own, so the fence is longer than any run of backticks inside it.
  const longest = Math.max(2, ...(source.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const message = [
    "Show this surface again with `surface_open`, so we can go on refining it here.",
    "If a surface with its id is already open here, give this one another id.",
    ...(source.startsWith("# $data:") ? ["Its first line holds the `data` it was shown with: pass that along."] : []),
    "",
    `${fence}kdl`,
    source.trimEnd(),
    fence,
  ].join("\n");
  if (message.length > MESSAGE_CHARS) {
    throw new Error("it is too large for one message. Save it as a template, and ask Claude to open that file.");
  }
  return message;
}

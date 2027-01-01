// Using a surface template (plan LB6): what a session is sent to start a surface from one, and the record that it was
// used. The stage's Templates tab, New session and the Library all use a template this way.

import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { TemplateRef } from "../../shared/templates.js";

/** A template to use: where it is, and what it is called. */
export type PickedTemplate = TemplateRef & { name: string };

/** Where a project keeps its templates, in its folder: core's `KIT_DIR`, which a page can't import. */
const KIT = ".moonvane/surfaces";

/** A template's source in the message, fenced past any backticks of its own. */
function inMessage(source: string): string[] {
  const longest = Math.max(2, ...(source.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return ["Its source is below.", "", `${fence}kdl`, source.trimEnd(), fence, ""];
}

const OPEN =
  "Open it with `surface_open`, with an `id` of your own and this case's content. A `# $data:` line it begins with is example data, not this case's.";

/**
 * What a session is sent to start a surface from a template, with what the user `wrote` after it. `cwd` is the folder
 * the session works in, or null when that isn't known here, as for a new worktree.
 *
 * A project's template is read from its file where the session works in that folder. Any other goes in the message,
 * which every session can take: one that started before the template was saved, and one Claude isn't told of. Only one
 * too large for a message is left for Claude to get: one of your own with `surface_template`, which a session has when
 * its prompt lists templates of yours. A project's that large, for a session elsewhere, rejects.
 */
export async function templateMessage(
  read: TemplatesBridge["read"],
  template: PickedTemplate,
  cwd: string | null,
  wrote: string,
): Promise<string> {
  const { name, file } = template;
  const message = (found: string[]) =>
    [
      `Start a surface from my template “${name}”.`,
      ...found,
      OPEN,
      ...(wrote.trim() === "" ? [] : ["", wrote.trim()]),
    ].join("\n");
  if (template.shelf === "project" && template.folder === cwd)
    return message([`Its source is the file \`${KIT}/${file}\` in this folder: read it.`]);
  const { name: _, ...at } = template;
  // The session hasn't the macros of the template's kit.
  const source = await read(at, true);
  const whole = message(inMessage(source));
  if (whole.length <= MESSAGE_CHARS) return whole;
  if (template.shelf === "own") {
    return message([
      `It is too large for a message: get its source with \`surface_template\`, file \`${file}\`. If you have no such tool, or it has no such file, say so and stop.`,
    ]);
  }
  // Moved to your own shelf it would lose the macros it uses, and be one with a mistake.
  const moves = (await read(at)) === source;
  throw new Error(
    `“${name}” is too large for one message, and this session doesn't work in its project's folder. ${moves ? "Move it to your own templates to use it anywhere." : "Use it in a session that does."}`,
  );
}

/**
 * Uses a template: `send` gets the message for a session that works in `cwd`, to start one with it or to say it in one
 * that runs, and once it is sent the template counts as used now. Rejects, with nothing recorded, when the message
 * can't be made or sent.
 */
export async function sendTemplate(
  templates: Pick<TemplatesBridge, "read" | "used">,
  template: PickedTemplate,
  to: { cwd: string | null; wrote: string; send: (message: string) => void | Promise<void> },
): Promise<void> {
  await to.send(await templateMessage(templates.read, template, to.cwd, to.wrote));
  const { name: _, ...at } = template;
  await templates.used(at);
}

// Using a surface template (plan LB6): what a session is sent to start a surface from one, and the record that it was
// used. The stage's Templates tab, New session and the Library all use a template this way.

import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import type { TemplatesBridge } from "../../shared/ipc.js";
import type { TemplateRef } from "../../shared/templates.js";

/** A template to use: where it is, and what it is called. */
export type PickedTemplate = TemplateRef & { name: string };

/** Where a project keeps its templates, in its folder: core's `KIT_DIR`, which a page can't import. */
const KIT = ".moonvane/surfaces";

/** A project's template as source in the message, fenced past any backticks of its own. */
function inMessage(source: string): string[] {
  const longest = Math.max(2, ...(source.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return ["Its source is below.", "", `${fence}kdl`, source.trimEnd(), fence, ""];
}

/**
 * What a session is sent to start a surface from a template, with what the user `wrote` after it. Claude reads the
 * source itself where it can, so a template of any size fits: one of your own with `surface_template`, which every
 * session that shows surfaces has, and a project's from its file when the session works in that folder (`cwd`; null
 * for a folder that isn't known yet, such as a new worktree). A project's template for a session anywhere else goes in
 * the message, and rejects when it is too large for one.
 */
export async function templateMessage(
  read: TemplatesBridge["read"],
  template: PickedTemplate,
  cwd: string | null,
  wrote: string,
): Promise<string> {
  const { name, file } = template;
  const source =
    template.shelf === "own"
      ? [`Get its source with \`surface_template\`, file \`${file}\`.`]
      : template.folder === cwd
        ? [`Its source is the file \`${KIT}/${file}\` in this folder: read it.`]
        : inMessage(await read({ shelf: "project", folder: template.folder, file }));
  const message = [
    `Start a surface from my template “${name}”.`,
    ...source,
    "Open it with `surface_open`, with an `id` of your own and this case's content. A `# $data:` line it begins with is example data, not this case's.",
    ...(wrote.trim() === "" ? [] : ["", wrote.trim()]),
  ].join("\n");
  if (message.length > MESSAGE_CHARS) {
    throw new Error(
      `“${name}” is too large for one message, and this session doesn't work in its project's folder. Move it to your own templates to use it anywhere.`,
    );
  }
  return message;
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

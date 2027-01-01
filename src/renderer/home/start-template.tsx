// The template a new session's surface starts from (plan LB6, board LB-home): the tiles under the message box, the chip
// on it, and the first message that asks for the surface.

import type { ReactNode } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import { errorText } from "../error-text.js";
import { type PickedTemplate, templateMessage } from "../parts/use-template.js";
import { HomeTemplates } from "../templates/HomeTemplates.js";
import { TemplateChip } from "../templates/TemplateChip.js";
import type { Where } from "./WhereMenu.js";

export type StartTemplates = Pick<TemplatesBridge, "list" | "read" | "used" | "onChange">;

type Draft = {
  template: PickedTemplate | null;
  setTemplate: (to: PickedTemplate | null) => void;
  message: string;
  starting: boolean;
  setError: (error: string | null) => void;
  focus: () => void;
};

/**
 * `templates` is undefined while Settings › Surfaces has New session offer none and none is picked: one picked in the
 * Library is still used, and `tiles` is then false, so that none are offered under the message box.
 */
export function useStartTemplate(
  templates: StartTemplates | undefined,
  draft: Draft,
  folder: string | null,
  tiles: boolean,
) {
  const template = templates ? draft.template : null;
  const pick = (to: PickedTemplate | null) => {
    if (draft.starting) return;
    draft.setTemplate(to);
    draft.setError(null);
    draft.focus();
  };
  return {
    template,
    /** Over the message's text. */
    chip: template && <TemplateChip name={template.name} onRemove={() => pick(null)} />,
    /** Where the starters stand, which it shows itself until a template has been used. */
    tiles:
      templates && tiles
        ? (starters: ReactNode) => (
            <HomeTemplates templates={templates} folder={folder} picked={template} onPick={pick}>
              {starters}
            </HomeTemplates>
          )
        : undefined,
    /** Why `what` can't start while a template is picked, which only a session's first message carries; else null. */
    refusal: (what: string) =>
      template && `${what} can't start from a template. Take “${template.name}” off the message first.`,
    /**
     * The session's first message, which `first` makes from what the user wrote: with a template picked it asks for
     * its surface before that. Only a session in the folder itself is known to work there, so a new worktree and a
     * coordinator get a project's template in the message.
     */
    first: async <First,>(at: { cwd: string; where: Where }, first: (wrote?: string) => First): Promise<First> => {
      if (!templates || !template) return first();
      const cwd = at.where === "folder" ? at.cwd : null;
      return first(await templateMessage(templates.read, template, cwd, draft.message.trim()));
    },
    /**
     * Counts the picked template as used now, once its message is on its way. The session has started by then, so a
     * use that can't be kept is said on its own and fails nothing.
     */
    used: async () => {
      if (!templates || !template) return;
      const { name, ...at } = template;
      await templates.used(at).catch((err: unknown) => {
        draft.setError(`The session started, but “${name}” couldn't be marked as used: ${errorText(err)}`);
      });
    },
  };
}

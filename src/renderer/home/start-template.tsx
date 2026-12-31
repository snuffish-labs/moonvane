// The template a new session's surface starts from (plan LB6, board LB-home): the tiles under the message box, the chip
// on it, and the first message that asks for the surface.

import { type ReactNode, Suspense } from "react";
import type { TemplatesBridge } from "../../shared/ipc.js";
import { lazyView } from "../lazy-view.js";
import { type PickedTemplate, sendTemplate } from "../parts/use-template.js";
import { TemplateChip } from "../templates/TemplateChip.js";
import type { Where } from "./WhereMenu.js";

// Only a window with a template that was used needs them, and each draws a surface.
const HomeTemplates = lazyView(async () => (await import("../templates/HomeTemplates.js")).HomeTemplates);

export type StartTemplates = Pick<TemplatesBridge, "list" | "read" | "used" | "onChange">;

type Draft = {
  template: PickedTemplate | null;
  setTemplate: (to: PickedTemplate | null) => void;
  message: string;
  starting: boolean;
  setError: (error: string | null) => void;
  focus: () => void;
};

/** `templates` is undefined while Settings › Surfaces has New session offer none: then none is picked either. */
export function useStartTemplate(templates: StartTemplates | undefined, draft: Draft, folder: string | null) {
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
      templates &&
      ((starters: ReactNode) => (
        <Suspense fallback={null}>
          <HomeTemplates templates={templates} folder={folder} picked={template} onPick={pick}>
            {starters}
          </HomeTemplates>
        </Suspense>
      )),
    /** Why `what` can't start while a template is picked, which only a session's first message carries; else null. */
    refusal: (what: string) =>
      template && `${what} can't start from a template. Take “${template.name}” off the message first.`,
    /**
     * Does `how` with the first message, which `first` makes from what the user wrote. With a template picked the
     * message asks for its surface first, and once `how` is done the template counts as used. Only a session in the
     * folder itself is known to work there: a new worktree and a coordinator get a project's template in the message.
     */
    withFirst: <First,>(
      at: { cwd: string; where: Where },
      first: (wrote?: string) => First,
      how: (first: First) => Promise<void>,
    ): Promise<void> => {
      if (!templates || !template) return how(first());
      return sendTemplate(templates, template, {
        ...{ cwd: at.where === "folder" ? at.cwd : null, wrote: draft.message.trim() },
        send: (text) => how(first(text)),
      });
    },
  };
}

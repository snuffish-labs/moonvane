import type { WorkItemDetails, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { useEffect, useState } from "react";
import { errorText } from "../window/actions.js";
import { numberIn, type PaletteContext, type PaletteItem, workItem } from "./items.js";

/** How long typing rests before Azure DevOps is asked. */
const REST = 250;

/** The work items with a number, or why there are none to show. */
type Numbered = { items: PaletteItem[]; note: string | null };
export type LookUp = (id: number) => Promise<Numbered>;

const NOTHING: Numbered = { items: [], note: null };

/** Reads the work item with a number in each organization your work is in; one without it isn't a failure. */
export async function lookUpItem(
  id: number,
  organizations: readonly string[],
  read: (item: WorkItemKey) => Promise<WorkItemDetails>,
  acts: Pick<PaletteContext, "openItem" | "startItem">,
): Promise<Numbered> {
  if (organizations.length === 0) return NOTHING;
  const errors: string[] = [];
  const items = await Promise.all(
    organizations.map((organization) =>
      read({ organization, id }).then(
        (item) => [workItem(item, acts)],
        (err: unknown) => {
          const error = errorText(err);
          if (!/\banswered 404\b/.test(error)) errors.push(error);
          return [];
        },
      ),
    ),
  );
  if (errors.length > 0) return { items: items.flat(), note: `Couldn't read #${id}. ${errors.join(" ")}` };
  return { items: items.flat(), note: `There is no #${id} in ${organizations.join(" or ")}.` };
}

/** The work item whose number is typed after `#`, read from Azure DevOps unless `known` has it. */
export function useNumbered(query: string, known: readonly PaletteItem[], lookUp: LookUp): Numbered {
  const typed = numberIn(query);
  const id = typed !== null && known.some((item) => item.tag === `#${typed}`) ? null : typed;
  const [found, setFound] = useState<Numbered & { id: number | null }>({ ...NOTHING, id: null });
  useEffect(() => {
    if (id === null) return;
    let current = true;
    const rest = setTimeout(() => {
      lookUp(id).then(
        (numbered) => current && setFound({ ...numbered, id }),
        (err: unknown) => current && setFound({ items: [], note: errorText(err), id }),
      );
    }, REST);
    return () => {
      current = false;
      clearTimeout(rest);
    };
  }, [id, lookUp]);
  if (id === null) return NOTHING;
  return found.id === id ? found : { items: [], note: `Looking for #${id}…` };
}

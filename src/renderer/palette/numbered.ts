import { useEffect, useRef, useState } from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { errorText } from "../error-text.js";
import { numberIn, type PaletteContext, type PaletteItem, workItem } from "./items.js";

/** How long typing rests before Azure DevOps is asked. */
const REST = 250;

/** The work items with a number, and what to say of the search for them, if anything. */
type Numbered = { items: PaletteItem[]; note: string | null };

/** What the palette does with a work item. */
export type ItemActs = Pick<PaletteContext, "openItem" | "startItem">;

const NOTHING: Numbered = { items: [], note: null };

/**
 * Reads the work item with a number in each organization the sign-in reaches, and gives `show` what is known after each
 * answer, so one that is slow holds nothing up. An organization without the item isn't a failure.
 */
async function lookUpItem(
  id: number,
  devOps: Pick<ItemsBridge, "organizations" | "read">,
  acts: ItemActs,
  show: (found: Numbered) => void,
): Promise<void> {
  const organizations = await devOps.organizations();
  const items: PaletteItem[] = [];
  const errors: string[] = [];
  let waiting = organizations.length;
  const noteNow = () => {
    if (errors.length > 0) return `Couldn't read #${id}. ${errors.join(" ")}`;
    if (items.length > 0) return null;
    return waiting > 0 ? `Looking for #${id}…` : `There is no #${id} in ${organizations.join(" or ")}.`;
  };
  await Promise.all(
    organizations.map(async (organization) => {
      try {
        items.push(workItem(await devOps.read({ organization, id }), acts));
      } catch (err) {
        const error = errorText(err);
        if (!/\banswered 404\b/.test(error)) errors.push(error);
      }
      waiting -= 1;
      show({ items: [...items], note: noteNow() });
    }),
  );
}

/** The work item whose number is typed after `#`, read from Azure DevOps unless `known` has it. */
export function useNumbered(
  query: string,
  known: readonly PaletteItem[],
  devOps: Pick<ItemsBridge, "organizations" | "read">,
  acts: ItemActs,
): Numbered {
  const typed = numberIn(query);
  const id =
    typed !== null && known.some((item) => item.group === "Work items" && item.tag === `#${typed}`) ? null : typed;
  const [found, setFound] = useState<Numbered & { id: number | null }>({ ...NOTHING, id: null });
  // The window makes new ones as it draws, which mustn't ask again.
  const latest = useRef(acts);
  latest.current = acts;
  useEffect(() => {
    if (id === null) return;
    let current = true;
    const show = (numbered: Numbered) => current && setFound({ ...numbered, id });
    const rest = setTimeout(() => {
      lookUpItem(id, devOps, latest.current, show).catch((err: unknown) =>
        show({ items: [], note: `Couldn't look for #${id}. ${errorText(err)}` }),
      );
    }, REST);
    return () => {
      current = false;
      clearTimeout(rest);
    };
  }, [id, devOps]);
  if (id === null) return NOTHING;
  return found.id === id ? found : { items: [], note: `Looking for #${id}…` };
}

// Which surfaces a row in the receipt can show on the stage, from the view that holds the stage.

import { createContext } from "react";

export interface SurfaceLinks {
  /** The ids of the surfaces that are open beside the chat; a closed one can't be shown. */
  open: ReadonlySet<string>;
  show: (id: string) => void;
}

export const SurfaceLinksContext = createContext<SurfaceLinks | null>(null);

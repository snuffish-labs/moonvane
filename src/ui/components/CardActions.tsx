import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import { Fresh } from "./Fresh.js";

/** Where a card's buttons stand when that isn't in the card: Needs you's bar under the open entry, null until it is drawn. */
export const ActionsSlot = createContext<HTMLElement | null | undefined>(undefined);

/** The buttons that answer a card, at its foot or in the bar of the view it is open in. `words` stays in the card. */
export function CardActions(props: { className: string; words?: ReactNode; children: ReactNode }) {
  const { className, words, children } = props;
  const slot = useContext(ActionsSlot);
  if (slot === undefined)
    return (
      <footer className={className}>
        {words}
        {children}
      </footer>
    );
  return (
    <>
      {words && <div className={className}>{words}</div>}
      {slot &&
        createPortal(
          <Fresh>
            <div className={className}>{children}</div>
          </Fresh>,
          slot,
        )}
    </>
  );
}

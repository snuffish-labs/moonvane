import { Chevron } from "../list/ListGroup.js";

/** A row's chevron, which opens it in place; L and H do the same. */
export const RowToggle = (props: { title: string; open: boolean; onToggle: (open: boolean) => void }) => (
  <button
    type="button"
    tabIndex={-1}
    aria-label={`${props.open ? "Close" : "Open"} ${props.title} here`}
    onClick={() => props.onToggle(!props.open)}
  >
    <Chevron open={props.open} />
  </button>
);

import { Button } from "../../ui/components/Button.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { narrowTo } from "./narrowed.js";

/** A list that has nothing in the place it is narrowed to, and the way back to all of it. */
export const Nowhere = ({ line }: { line: string }) => (
  <EmptyState scene="calm" line={line}>
    <Button variant="secondary" onClick={() => narrowTo(null)}>
      Show everywhere
    </Button>
  </EmptyState>
);

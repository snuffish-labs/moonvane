import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { errorText } from "../error-text.js";

/** Has Claude read what it couldn't once more, and says why when it can't. `kbd` is the view's own key, which presses it. */
export function ReadAgain({ kbd, onReadAgain }: { kbd: string | null; onReadAgain: () => Promise<void> }) {
  const [refused, setRefused] = useState<string | null>(null);
  return (
    <>
      <Button
        variant="secondary"
        {...(kbd ? { kbd, "data-read-again": "" } : {})}
        onClick={() => {
          setRefused(null);
          onReadAgain().catch((err: unknown) => setRefused(errorText(err)));
        }}
      >
        Read again
      </Button>
      {refused && (
        <span className="kd-pulls-error" role="alert">
          It couldn't be read again: {refused}
        </span>
      )}
    </>
  );
}

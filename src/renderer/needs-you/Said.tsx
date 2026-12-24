import { Button } from "../../ui/components/Button.js";

/**
 * An open entry that is answered elsewhere (board needs-you, plan DO8): where it stands, what is new in the words of who
 * said it, and the way there. Only a mention can be set aside; the others leave once you have looked.
 */
export function SaidView(props: {
  note: string | null;
  said: string;
  /** What the way there is called. */
  way: string;
  onOpen: () => void;
  onNotNow?: () => void;
  skip: (() => void) | null;
}) {
  const { note, said, way, onOpen, onNotNow, skip } = props;
  return (
    <>
      {note !== null && <p className="kd-card-note">{note}</p>}
      <h2 className="kd-needs-said-to-you">{said}</h2>
      <div className="kd-needs-actions" data-spread="">
        <Button variant="quiet" kbd="↵" onClick={onOpen}>
          {way}
        </Button>
        <span>
          {onNotNow && (
            <Button variant="secondary" kbd="X" onClick={onNotNow}>
              Not now
            </Button>
          )}
          {skip && (
            <Button variant="secondary" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
        </span>
      </div>
    </>
  );
}

import { type ReactNode, Suspense } from "react";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";

/**
 * An open entry that is answered elsewhere (board needs-you, plan DO8): what it is about, who it is from, what is new,
 * and the way there. Only a mention can be set aside; the others leave once you have looked.
 */
export function SaidView(props: {
  title: string;
  from: string | null;
  /** What was written, as its author wrote it. */
  children?: ReactNode;
  /** What the way there is called. */
  way: string;
  mac: boolean;
  onOpen: () => void;
  onNotNow?: () => void;
  skip: (() => void) | null;
}) {
  const { title, from, children, way, mac, onOpen, onNotNow, skip } = props;
  const chips = useKeys(mac);
  return (
    <>
      <h2 className="kd-needs-said-to-you">{title}</h2>
      {from !== null && <p className="kd-card-note">{from}</p>}
      <Suspense fallback={null}>{children}</Suspense>
      <div className="kd-needs-actions" data-spread="">
        <Button variant="quiet" kbd="↵" onClick={onOpen}>
          {way}
        </Button>
        <span>
          {onNotNow && (
            <Button variant="secondary" kbd={chips("queue.notNow")} onClick={onNotNow}>
              Not now
            </Button>
          )}
          {skip && (
            <Button variant="secondary" kbd={chips("queue.skip")} onClick={skip}>
              Skip
            </Button>
          )}
        </span>
      </div>
    </>
  );
}

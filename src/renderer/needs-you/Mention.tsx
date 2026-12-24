import type { Discussion } from "@moonvane/azure-devops/protocol";
import { Button } from "../../ui/components/Button.js";

/** The open mention: the item, what was said, and the way to it. An answer is written on the item in Azure DevOps. */
export function MentionView(props: {
  mention: Discussion;
  onOpen: () => void;
  onNotNow: () => void;
  skip: (() => void) | null;
}) {
  const { mention, onOpen, onNotNow, skip } = props;
  return (
    <>
      <p className="kd-card-note">{mention.title}</p>
      <h2 className="kd-needs-said-to-you">{mention.comment.text}</h2>
      <div className="kd-needs-actions" data-spread="">
        <Button variant="quiet" kbd="↵" onClick={onOpen}>
          Open the item
        </Button>
        <span>
          <Button variant="secondary" kbd="X" onClick={onNotNow}>
            Not now
          </Button>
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

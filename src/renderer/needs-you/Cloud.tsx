import { type CloudAsk, cloudQuestion } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import { counted } from "../window/sessions.js";
import "../coordinator/under-turn.css";

/** A cloud session's open question (board CL-asks): Claude's comment and where it comes from. The answer is written on claude.ai. */
export function CloudAskView({ ask, onOpen, skip }: { ask: CloudAsk; onOpen: () => void; skip: (() => void) | null }) {
  const { pull, said } = ask;
  const more = said.text
    .split(/\n\s*\n/)
    .slice(1)
    .join("\n\n");
  const pushed = ask.commits === null ? "" : ` · ${counted(ask.commits, "commit")} pushed`;
  return (
    <>
      <p className="kd-under-caption">Cloud · asks on its pull request</p>
      <h2 className="kd-needs-said-to-you">{cloudQuestion(ask)}</h2>
      {more && <p className="kd-needs-cloud-more">{more}</p>}
      <p className="kd-under-caption kd-needs-cloud-from">
        Claude’s comment on {pull.draft ? "draft " : ""}pull request {pull.number} · {ask.repository} @ {ask.branch}
        {pushed}
      </p>
      <div className="kd-needs-actions" data-spread="">
        <span className="kd-needs-cloud-where">You answer on claude.ai.</span>
        <span>
          {skip && (
            <Button variant="quiet" kbd="S" onClick={skip}>
              Skip
            </Button>
          )}
          <Button variant="primary" kbd="↵" onClick={onOpen}>
            Open on claude.ai
          </Button>
        </span>
      </div>
    </>
  );
}

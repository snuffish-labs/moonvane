// The open cloud session (decision 1546, board CL-rows): where it runs, your task, and what GitHub shows of it. Its
// conversation is on claude.ai, so the chat's column holds no message box.

import type { CloudSession } from "../../main/cloud/cloud-sessions.js";
import { Button } from "../../ui/components/Button.js";
import { TurnState } from "../chat/TurnState.js";
import { clockTime } from "../clock.js";
import "../coordinator/under-turn.css";
import "../coordinator/works-in.css";
import "../session/surface-stage.css";
import "./cloud.css";

const MINUTE = 60_000;

/** "09:02, 1 min ago": when claude.ai was opened, and how long that is. */
function openedWords(at: number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - at) / MINUTE));
  const ago =
    minutes < 1
      ? "just now"
      : minutes < 60
        ? `${minutes} min ago`
        : minutes < 1440
          ? `${Math.floor(minutes / 60)} h ago`
          : `${Math.floor(minutes / 1440)} d ago`;
  return `${clockTime(at, now)}, ${ago}`;
}

export function CloudView(props: {
  session: CloudSession;
  now: number;
  /** Opens claude.ai with the task filled in again. */
  onOpen: () => void;
  onRemove: () => void;
}) {
  const { session, now, onOpen, onRemove } = props;
  const where = [session.repository, session.branch, session.from && `from ${session.from}`]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="kd-window-session">
      <section aria-label="Runs on" className="kd-plan-strip kd-works-in">
        <span className="kd-works-in-caps">Runs on</span>
        <div className="kd-works-in-folder">
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4.6 12.5h6.9a2.9 2.9 0 0 0 .5-5.76A4 4 0 0 0 4.3 7.5a2.55 2.55 0 0 0 .3 5z" />
          </svg>
          <strong>claude.ai</strong>
          <span className="kd-works-in-where" title={where}>
            {where}
          </span>
        </div>
        <span className="kd-cloud-strip-end">
          <Button variant="secondary" onClick={onOpen}>
            Open on claude.ai
          </Button>
        </span>
      </section>
      <div className="kd-window-body">
        <div className="kd-window-area kd-window-stage">
          <div className="kd-session-view">
            <div className="kd-session-split">
              <div className="kd-session-chat">
                <div className="kd-column" data-opened="">
                  <div className="kd-chat">
                    <div className="kd-turn">
                      <div className="kd-turn-mine">
                        <div className="kd-turn-stick">
                          <div className="kd-turn-words">
                            <div className="kd-msg kd-msg-user">
                              <h3 className="kd-said-by">You · opened on claude.ai</h3>
                              <div className="kd-said">
                                <span>{session.task}</span>
                              </div>
                            </div>
                          </div>
                          <TurnState
                            ring="idle"
                            title="Opened on claude.ai"
                            detail={openedWords(session.openedAt, now)}
                          />
                        </div>
                      </div>
                      <div className="kd-turn-claude">
                        <h3 className="kd-sr-only">GitHub</h3>
                        <div className="kd-result">
                          <h4>Nothing on GitHub yet.</h4>
                        </div>
                        <div className="kd-reply">
                          <div className="kd-msg kd-read">
                            <div className="kd-md">
                              <p>
                                MoonVane opened claude.ai with your task. This row follows the branch{" "}
                                <code>{session.branch}</code> from Claude’s first push. If you didn’t press send there,
                                open it again.
                              </p>
                            </div>
                          </div>
                        </div>
                        <div className="kd-under-actions">
                          <Button variant="primary" onClick={onOpen}>
                            Open on claude.ai
                          </Button>
                          <Button variant="quiet" onClick={onRemove}>
                            Remove the row
                          </Button>
                        </div>
                      </div>
                    </div>
                    {/* As under a chat's last turn: your side's column runs on to the foot. */}
                    <div className="kd-turn kd-turn-tail">
                      <div className="kd-turn-mine" />
                      <div className="kd-turn-claude" />
                    </div>
                  </div>
                  <div className="kd-composer">
                    <p className="kd-under-caption kd-cloud-foot">
                      You write to this session on claude.ai. MoonVane shows what it puts on GitHub.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

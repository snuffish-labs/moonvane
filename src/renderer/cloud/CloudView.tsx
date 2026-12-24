// The open cloud session (decision 1546, board CL-rows): where it runs, your task, and what GitHub shows of it. Its
// conversation is on claude.ai, so the chat's column holds no message box.

import type { Unread } from "../../main/cloud/cloud-pull.js";
import type { CloudRow } from "../../main/cloud/cloud-sessions.js";
import { cloudSaid } from "../../shared/cards.js";
import { Button } from "../../ui/components/Button.js";
import type { RingState } from "../../ui/components/StatusRing.js";
import { TurnState } from "../chat/TurnState.js";
import { clockTime } from "../clock.js";
import "../chat/ended.css";
import "../coordinator/under-turn.css";
import "../coordinator/works-in.css";
import "../session/surface-stage.css";
import { counted, pullName } from "../window/sessions.js";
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

type CloudViewProps = {
  session: CloudRow;
  now: number;
  /** Opens claude.ai with the task filled in again. */
  onOpen: () => void;
  onRemove: () => void;
  /** Reads GitHub again now. */
  onCheck: () => void;
};

/** Why GitHub couldn't be read, in the band an error of a turn has. */
function NotRead({ why, onCheck }: { why: string; onCheck: () => void }) {
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">MoonVane can’t read the branch.</h4>
      <p className="kd-ended-text">{why}</p>
      <p>So this row shows what GitHub had when MoonVane last read it.</p>
      <Button variant="secondary" onClick={onCheck}>
        Check again
      </Button>
    </div>
  );
}

const UNREAD_NEXT = {
  missing: " Install GitHub’s CLI and sign in with gh auth login.",
  "signed-out": " Sign in with gh auth login.",
  failed: "",
};

/** Why the pull request couldn't be read (board CL-no-gh), and what that leaves the row without. */
function PullNotRead({ unread, onCheck }: { unread: Unread; onCheck: () => void }) {
  return (
    <div className="kd-ended-error">
      <h4 className="kd-ended-title">MoonVane can’t read the pull request.</h4>
      <p className="kd-ended-text">{unread.why}</p>
      <p>
        So this row stops at Pushed, and can’t say when Claude asks you something or is done.
        {UNREAD_NEXT[unread.kind]}
      </p>
      <Button variant="secondary" onClick={onCheck}>
        Check again
      </Button>
    </div>
  );
}

/** The band over what GitHub had: the branch that couldn't be read, else the pull request that couldn't. */
function bandOf({ session, onCheck }: CloudViewProps) {
  if (session.failed !== null) return <NotRead why={session.failed} onCheck={onCheck} />;
  return session.unread && <PullNotRead unread={session.unread} onCheck={onCheck} />;
}

/** Claude's side of the turn: what GitHub has of the branch. */
function OnGitHub(props: CloudViewProps) {
  const { session, now, onOpen, onRemove } = props;
  const { pushed, readAt } = session;
  const band = bandOf(props);
  if (pushed)
    return (
      <div className="kd-turn-claude">
        <h3 className="kd-sr-only">GitHub</h3>
        <div className="kd-result">
          <h4>{pushed.subject}</h4>
        </div>
        <p className="kd-under-caption">Its newest commit, pushed at {clockTime(pushed.at, now)}.</p>
        {band}
        {readAt !== null && (
          <p className="kd-under-caption">
            Read from GitHub at {clockTime(readAt, now)}. MoonVane can’t see whether it is working now.
          </p>
        )}
      </div>
    );
  return (
    <div className="kd-turn-claude">
      <h3 className="kd-sr-only">GitHub</h3>
      <div className="kd-result">
        <h4>Nothing on GitHub yet.</h4>
      </div>
      <div className="kd-reply">
        <div className="kd-msg kd-read">
          <div className="kd-md">
            <p>
              MoonVane opened claude.ai with your task. This row follows the branch <code>{session.branch}</code> from
              Claude’s first push. If you didn’t press send there, open it again.
            </p>
          </div>
        </div>
      </div>
      {band}
      <div className="kd-under-actions">
        <Button variant="primary" onClick={onOpen}>
          Open on claude.ai
        </Button>
        <Button variant="quiet" onClick={onRemove}>
          Remove the row
        </Button>
      </div>
    </div>
  );
}

/** The state under your task: what GitHub last showed, and when. */
function stateOf(session: CloudRow, now: number): { ring: RingState; title: string; detail: string } {
  const { pushed, pull } = session;
  if (!pushed) return { ring: "idle", title: "Opened on claude.ai", detail: openedWords(session.openedAt, now) };
  const said = cloudSaid(session);
  if (said && pull) {
    const detail = `On ${pullName(pull)}, at ${clockTime(said.at, now)}`;
    return said.what === "asks"
      ? { ring: "waiting", title: "Asks you", detail }
      : { ring: "done", title: "Done", detail };
  }
  const newest = `the newest at ${clockTime(pushed.at, now)}`;
  const detail = pushed.ahead ? `${counted(pushed.ahead.commits, "commit")}, ${newest}` : `Its commits, ${newest}`;
  return { ring: "idle", title: "Pushed", detail };
}

export function CloudView(props: CloudViewProps) {
  const { session, now, onOpen } = props;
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
                          <TurnState {...stateOf(session, now)} />
                        </div>
                      </div>
                      <OnGitHub {...props} />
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

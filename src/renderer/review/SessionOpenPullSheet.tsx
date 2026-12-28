// Confirmation sheet for opening a draft pull request, on GitHub or in Azure DevOps, from a local session's pushed branch.
// Nothing is sent until the user presses Open pull request.

import { numberOfKey } from "@moonvane/pulls/protocol";
import { useState } from "react";
import type { SessionPullTarget } from "../../main/pulls/session-pull.js";
import { mostOn } from "../../shared/cloud-pull-text.js";
import { HOSTS } from "../../shared/landing.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { isTooLong, PullDescription } from "../markdown/PullDescription.js";
import { SendFrame } from "../parts/SendFrame.js";
import "./session-open-pull.css";

export function SessionOpenPullSheet(props: {
  sessionId: string;
  target: SessionPullTarget;
  /** With what to say of it. */
  onOpened: (news: string) => void;
  onClose: () => void;
}) {
  const { sessionId, target, onOpened, onClose } = props;
  const [title, setTitle] = useState(target.title);
  const [description, setDescription] = useState(target.description);
  const [sending, setSending] = useState(false);
  const [wrong, setWrong] = useState<string | null>(null);

  // Why the repository takes no draft, once it was asked: it can still open ready for review, which is a press of its own.
  const [noDrafts, setNoDrafts] = useState<string | null>(null);
  const { name } = HOSTS[target.host];
  const most = mostOn(target.host);

  const send = async () => {
    const ready = noDrafts !== null;
    setSending(true);
    setWrong(null);
    try {
      const opened = await bridge().pulls.openSessionPull(sessionId, { title, description, ...(ready && { ready }) });
      if ("pull" in opened) {
        const number = numberOfKey(opened.pull);
        return onOpened(
          ready
            ? `Pull request ${number} opened on ${name}, ready for review.`
            : `Draft pull request ${number} opened on ${name}.`,
        );
      }
      setNoDrafts(opened.noDrafts);
    } catch (err) {
      setWrong(errorText(err));
    }
    setSending(false);
  };
  const said = wrong ?? noDrafts;

  return (
    <SendFrame
      title="Open a pull request"
      wrong={
        said === null
          ? null
          : { head: wrong ? "Opening the pull request didn’t finish." : "No draft was opened.", why: said }
      }
      busy={sending}
      over={false}
      note={noDrafts === null ? `Opens as a draft on ${name}, as you.` : `Opens on ${name} ready for review, as you.`}
      send={sending ? "Opening…" : noDrafts === null ? "Open pull request" : "Open ready for review"}
      disabled={title.trim() === "" || isTooLong(description, target.host)}
      onSend={() => void send()}
      onClose={onClose}
    >
      <dl className="kd-send-facts kd-session-pull">
        <dt>Title</dt>
        <dd>
          <input
            className="kd-session-pull-field"
            aria-label="Title"
            maxLength={most.title}
            readOnly={sending}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </dd>
        <dt>Description</dt>
        <dd>
          <PullDescription host={target.host} value={description} onChange={setDescription} disabled={sending} />
        </dd>
        <dt>Branches</dt>
        <dd>
          {target.source} into {target.target} ({target.repository})
        </dd>
      </dl>
    </SendFrame>
  );
}

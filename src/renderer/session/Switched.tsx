// Over the message box once another branch came to the folder a session shares (SS8, board RN-branch).

import type { ProviderId } from "@moonvane/core/protocol";
import type { Switched as Info } from "../../main/sessions/sessions.js";
import { useWaited } from "../chat/WaitingBand.js";
import { providerName } from "../parts/provider-badge.js";
import "./switched.css";

/** `told` while a turn runs: the assistant hears of it in that turn. */
export function Switched({
  switched,
  told,
  provider,
}: {
  switched: Info;
  told: boolean;
  provider?: ProviderId | undefined;
}) {
  const { from, to, at, by } = switched;
  const age = useWaited(at);
  const who = providerName(provider);
  return (
    <div className="kd-switched">
      <p role="status">
        <strong>
          This folder is on {to ?? "no branch"} now, not {from ?? "a detached HEAD"}.
        </strong>{" "}
        {by === null ? "It was switched" : `${by} switched it`} {age ? `${age} ago` : "just now"}.{" "}
        {told ? `${who} has been told.` : `${who} is told with your next message.`}
      </p>
    </div>
  );
}

import { useState } from "react";
import type { Handover } from "../../shared/protocol";

function HandoverLead({
  handover,
  appUrl,
  command,
}: {
  handover: Handover;
  appUrl: string | null;
  command: React.ReactNode;
}) {
  const original = handover.toOriginal;
  const short = handover.sessionId.slice(0, 8);
  const carries = original
    ? "Your picks and build contracts are in the hand-back note."
    : "The conversation, picks and mockups carry over.";
  if (appUrl !== null) {
    const lead = handover.openedApp
      ? `${original ? `Your session (${short}) opened` : "The session opened"} in the Claude desktop app. ${carries} Not there? Open it again:`
      : `Open ${original ? `your session (${short})` : "the session"} in the Claude desktop app. ${carries}`;
    return (
      <>
        <h3>{original ? "Back to your session in the Claude app" : "Continue in the Claude app"}</h3>
        <p>{lead}</p>
        <p className="handover-open">
          <a className="btn-blue" href={appUrl}>
            Open in Claude app
          </a>
        </p>
        <p>Or run this in a terminal:</p>
        {command}
      </>
    );
  }
  if (original) {
    return (
      <>
        <h3>Back to your terminal session</h3>
        <p>
          Go back to the terminal session you started vc from ({short}). {carries} Closed it? Run:
        </p>
        {command}
      </>
    );
  }
  return (
    <>
      <h3>Continue in your terminal</h3>
      <p>Run this in a terminal; the conversation, picks and mockups carry over.</p>
      {command}
    </>
  );
}

/**
 * After ⟲ Back: where the session goes on. Started from the Claude desktop app, vc has asked the OS to
 * open the session there; the link opens it again, and the terminal command stays as the fallback.
 * vc ran a copy (`vc --fork`): by default that is the original session, and the hand-back message tells
 * it what the copy decided.
 */
export function HandoverPage({ handover }: { handover: Handover }) {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).then(() => setCopied(text));
  };
  const appUrl = handover.returnTo === "desktop" ? handover.appUrl : null;
  const handback = handover.handback;
  const command = (
    <div className="cmd">
      <span>{handover.command}</span>
      <button type="button" className="copy" onClick={() => copy(handover.command)}>
        {copied === handover.command ? "Copied" : "Copy"}
      </button>
    </div>
  );
  return (
    <div className="handover-done">
      <HandoverLead handover={handover} appUrl={appUrl} command={command} />
      {handback && (
        <>
          <p>Send this to your session, unless it already picked it up when vc stopped:</p>
          <div className="cmd">
            <span>{handback.message}</span>
            <button type="button" className="copy" onClick={() => copy(handback.message)}>
              {copied === handback.message ? "Copied" : "Copy"}
            </button>
          </div>
        </>
      )}
      <p>
        Last pick and build contract: <span className="mono handover-path">{handover.resultPath}</span>
      </p>
      {handover.copyId && (
        <p style={{ marginTop: 6 }}>
          The app's conversation stays in session {handover.copyId.slice(0, 8)}, a copy nobody continues.
        </p>
      )}
      {handover.originalId && (
        <p style={{ marginTop: 6 }}>
          Your original {appUrl !== null ? "" : "terminal "}session ({handover.originalId.slice(0, 8)}) is older than
          this one: don't continue there.
        </p>
      )}
    </div>
  );
}

// Another app on the computer, beside the session whose Claude uses it (plan CU2, docs/design/README.md "Another app"):
// its window as main last saw it, and what Claude does there. You look on: the app itself is where you use it.

import { Square } from "lucide-react";
import { useState } from "react";
import { createPortal } from "react-dom";
import type { OtherAppShown, PicturePart } from "../../shared/other-app.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";
import { isMac, stopKey } from "../keys.js";
import { AppWords } from "./AppWords.js";
import "./app-pane.css";

const share = (part: number) => `${part * 100}%`;
const placed = ({ x, y, width, height }: PicturePart) => ({
  ...{ left: share(x), top: share(y), width: share(width), height: share(height) },
});

function footOf({ act, using, app }: OtherAppShown): string {
  if (act !== null) return act;
  return using ? `uses ${app.name}` : `no longer uses ${app.name}`;
}

export function OtherAppPane(props: {
  session: string;
  shown: OtherAppShown;
  /** Where the stage's head has room for Stop. */
  head: HTMLElement | null;
  mac?: boolean;
}) {
  const { session, shown, head, mac = isMac() } = props;
  const { app, picture, read, at, on, using } = shown;
  const [error, setError] = useState<string | null>(null);
  const ask = (what: "stop" | "close") => () => {
    setError(null);
    bridge()
      .otherApp[what](session)
      .catch((err: unknown) => setError(errorText(err)));
  };
  return (
    <section className="kd-app" aria-label={app.name}>
      {head &&
        createPortal(
          using ? (
            // The key works from every program; main holds it (src/main/other-apps/stop-key.ts).
            <Button variant="secondary" kbd={stopKey(mac)} onClick={ask("stop")}>
              <Square className="kd-surf-icon" aria-hidden="true" />
              Stop
            </Button>
          ) : (
            <Button variant="secondary" onClick={ask("close")}>
              Close
            </Button>
          ),
          head,
        )}
      {error && (
        <p className="kd-stage-alert" role="alert">
          {error}
        </p>
      )}
      <div className="kd-app-page kd-app-window">
        {read ? (
          <AppWords read={read} on={on ?? null} />
        ) : picture === null ? (
          <p className="kd-app-note">Nothing seen of its window yet</p>
        ) : (
          <div className="kd-app-seen">
            <img src={picture} alt={`The window of ${app.name}`} />
            {at && <span className="kd-app-at" style={placed(at)} />}
          </div>
        )}
      </div>
      <div className="kd-app-foot">
        <StatusRing state={using ? "working" : "idle"} size={14} />
        <span className="kd-app-note">
          <b>Claude </b>
          {footOf(shown)}
        </span>
      </div>
    </section>
  );
}

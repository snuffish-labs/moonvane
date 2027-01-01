// Settings › Your server (plan SV6, board SV-add): the steps to a server of your own. Once MoonVane has reached it,
// `ServerPage` says how it is.

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { ServerState } from "../../main/server/server-sessions.js";
import type { OwnServerBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { copyText, type Report } from "../../ui/components/ReportButton.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { errorText } from "../error-text.js";
import { Group, Row, ServerPage } from "./ServerPage.js";

const COMMAND = "moonvane --remote-control";

export function YourServer(props: {
  bridge: OwnServerBridge;
  onAddress: (address: string | null) => Promise<void>;
  /** Opens a session of its. */
  onShow: (id: string) => void;
  /** Settings is at this page, or shows what a search found. */
  isAt: boolean;
  isSearched: boolean;
  /** Goes to the top of this page. */
  onTop: () => void;
}) {
  const { bridge, onAddress, ...page } = props;
  // Undefined until main has said.
  const [state, setState] = useState<ServerState | null | undefined>();
  useEffect(() => bridge.onChange(setState), [bridge]);
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<Report | null>(null);
  if (state === undefined) return null;

  const shown = (work: Promise<void>) => {
    setError(null);
    void work.catch((err: unknown) => setError(errorText(err)));
  };
  const leave = () => {
    // It stays in the box, to be put right.
    setAddress(state?.address ?? "");
    shown(onAddress(null));
  };
  const tryNow = (
    <Button variant="secondary" onClick={() => shown(bridge.tryNow())}>
      Try again
    </Button>
  );
  // In the row it is about: over the rows it would come in behind the heading that stays in place.
  const failed = error && (
    <span className="kd-settings-note kd-settings-error" role="alert">
      {error}
    </span>
  );
  if (state?.reached) {
    return (
      <ServerPage {...page} state={state} bridge={bridge} failed={failed}>
        {state.lost && tryNow}
        <Button variant="secondary" onClick={leave}>
          Disconnect
        </Button>
      </ServerPage>
    );
  }
  const lost = state?.lost;
  return (
    <Group title="Connect">
      <Row
        ring="idle"
        label="Set the server up"
        note={copied?.text ?? `On the server, in a terminal: ${COMMAND}. It asks one thing at a time.`}
      >
        <Button
          variant="secondary"
          onClick={() =>
            void copyText(COMMAND, "Copied. Paste it in a terminal on the server.", "the command").then(setCopied)
          }
        >
          Copy
        </Button>
      </Row>
      {state ? (
        <Row ring="done" label="Where it is" note={state.address}>
          <Button variant="secondary" onClick={leave}>
            Change
          </Button>
        </Row>
      ) : (
        <AddressRow address={address} onChange={setAddress} onConnect={(to) => shown(onAddress(to))} failed={failed} />
      )}
      <Row
        ring={lost ? "error" : "idle"}
        label={lost ? "MoonVane can't reach it" : "MoonVane reaches it"}
        note={reachOf(state)}
        failed={state && failed}
      >
        {lost && tryNow}
      </Row>
    </Group>
  );
}

function reachOf(state: ServerState | null): string {
  if (!state) return "Over SSH, with the keys you have. No port is opened.";
  return state.lost ? state.lost.why : "Reaching it…";
}

function AddressRow(props: {
  address: string;
  onChange: (address: string) => void;
  onConnect: (address: string) => void;
  failed: ReactNode;
}) {
  const address = props.address.trim();
  const connect = (e: FormEvent) => {
    e.preventDefault();
    props.onConnect(address);
  };
  return (
    <form className="kd-settings-row" onSubmit={connect}>
      <StatusRing state="waiting" size={14} />
      <div className="kd-settings-text">
        <label className="kd-settings-label" htmlFor="kd-server-address">
          Where it is
        </label>
        <span className="kd-settings-note">
          As you write it after ssh: sam@north.example.com, or a name from your SSH settings.
        </span>
        {props.failed}
      </div>
      <input
        id="kd-server-address"
        className="kd-settings-token"
        placeholder="sam@north"
        autoComplete="off"
        spellCheck={false}
        value={props.address}
        onChange={(e) => props.onChange(e.target.value)}
      />
      <Button variant="primary" type="submit" disabled={address === ""}>
        Connect
      </Button>
    </form>
  );
}

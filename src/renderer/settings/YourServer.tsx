// Settings › Your server (plan SV6, boards SV-add and SV-server): the steps to a server of your own, and once MoonVane has
// reached it, how it is.

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import type { ServerState } from "../../main/server/server-sessions.js";
import type { OwnServerBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import { copyText, type Report } from "../../ui/components/ReportButton.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";

const COMMAND = "moonvane --remote-control";

export function YourServer(props: { bridge: OwnServerBridge; onAddress: (address: string | null) => Promise<void> }) {
  const { bridge, onAddress } = props;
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
      <Group title="Connection">
        <Row ring={state.lost ? "error" : "done"} label={state.name} note={noteOf(state)} failed={failed}>
          {state.lost && tryNow}
          <Button variant="secondary" onClick={leave}>
            Disconnect
          </Button>
        </Row>
      </Group>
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

const noteOf = ({ address, paused, lost }: ServerState) =>
  lost
    ? `${address} · not reached since ${clockTime(lost.since, Date.now())}. ${lost.why}`
    : `${address} · reached now${paused ? " · paused" : ""}`;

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

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="kd-settings-group">
    <h2 className="kd-settings-caps">{title}</h2>
    <div className="kd-settings-rows">{children}</div>
  </div>
);

const Row = (props: { ring: RingState; label: string; note: string; failed?: ReactNode; children?: ReactNode }) => (
  <div className="kd-settings-row">
    <StatusRing state={props.ring} size={14} />
    <div className="kd-settings-text">
      <span className="kd-settings-label">{props.label}</span>
      <span className="kd-settings-note">{props.note}</span>
      {props.failed}
    </div>
    {props.children}
  </div>
);

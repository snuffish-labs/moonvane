// Settings › Phone (decision 1651, boards PH-off, PH-setup, PH-pair and PH-paired): the steps that let an iPhone reach
// MoonVane, and the phones that may.

import { type ReactNode, useCallback, useEffect, useState } from "react";
import { encode } from "uqr";
import type { PhoneBridge } from "../../shared/ipc.js";
import { computerOf, type PairingCode, type Phone, type PhoneState } from "../../shared/phone.js";
import { Button } from "../../ui/components/Button.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";

/** How long ago a phone may have asked for something and still be here now; main notes it once a minute. */
const NOW_MS = 2 * 60_000;

const TAILSCALE = {
  off: null,
  looking: { ring: "idle", label: "Looking for Tailscale…", note: "" },
  missing: {
    ring: "waiting",
    label: "Tailscale isn't installed here",
    note: "Install it on this computer and on the phone, and sign in with the same account on both.",
  },
  stopped: {
    ring: "waiting",
    label: "Tailscale isn't running here",
    note: "Open it on this computer and on the phone, signed in with the same account on both.",
  },
  running: { ring: "done", label: "Tailscale is running", note: "" },
} satisfies Record<PhoneState["tailscale"], { ring: RingState; label: string; note: string } | null>;

export function PhoneSettings({
  bridge,
  shownError,
}: {
  bridge: PhoneBridge;
  shownError: (work: Promise<void>) => void;
}) {
  const [state, setState] = useState<PhoneState | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(
    () =>
      bridge.onChange((next) => {
        setState(next);
        setNow(Date.now());
      }),
    [bridge],
  );
  // Nobody asked for this look, so why it failed stands here and leaves what the page says of a change alone.
  const [unseen, setUnseen] = useState<string | null>(null);
  const look = useCallback(
    () =>
      void bridge.look().then(
        () => setUnseen(null),
        (err: unknown) => setUnseen(errorText(err)),
      ),
    [bridge],
  );
  // Coming back from Tailscale's app or page is when a step has changed.
  useEffect(() => {
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [look]);
  const code = state?.code ?? null;
  useEffect(() => {
    // A code counts down by the second; when a phone was seen can wait.
    const timer = setInterval(() => setNow(Date.now()), code ? 1000 : 30_000);
    return () => clearInterval(timer);
  }, [code]);

  const tailscale = state && TAILSCALE[state.tailscale];
  const failed = unseen && (
    <p className="kd-settings-error" role="alert">
      {unseen}
    </p>
  );
  if (!state) return failed;
  const { address, phones } = state;
  const host = address.state === "works" ? address.host : null;
  return (
    <>
      {failed}
      {tailscale && (
        <div className="kd-settings-group">
          <h2 className="kd-settings-caps">Set up</h2>
          <div className="kd-settings-rows">
            <Step
              ring={tailscale.ring}
              label={tailscale.label}
              note={host ? `This computer is ${computerOf(host)}.` : tailscale.note}
            >
              {state.tailscale === "missing" && (
                <Button variant="primary" onClick={() => shownError(bridge.openTailscale())}>
                  Get Tailscale
                </Button>
              )}
            </Step>
            <AddressStep address={address} onOpen={() => shownError(bridge.openTailscale())} onAgain={look} />
            {host && code ? (
              <CodeStep host={host} code={code} now={now} onCancel={() => shownError(bridge.withdraw())} />
            ) : (
              <PairStep ready={host !== null} more={phones.length > 0} onPair={() => shownError(bridge.offer())} />
            )}
          </div>
        </div>
      )}
      {state.tailscale === "off" && address.state === "failed" && (
        <div className="kd-settings-rows">
          <Step
            ring="error"
            label="Tailscale still has MoonVane's address"
            note={`${address.why} MoonVane tries again.`}
          />
        </div>
      )}
      {phones.length > 0 && <PairedPhones phones={phones} now={now} onRemove={(id) => shownError(bridge.remove(id))} />}
    </>
  );
}

function PairedPhones({ phones, now, onRemove }: { phones: Phone[]; now: number; onRemove: (id: string) => void }) {
  return (
    <div className="kd-settings-group">
      <h2 className="kd-settings-caps">Paired phones</h2>
      <div className="kd-settings-rows">
        {phones.map((phone) => (
          <div key={phone.id} className="kd-settings-row">
            <div className="kd-settings-text">
              <span className="kd-settings-label">{phone.name}</span>
              <span className="kd-settings-note">{phoneNote(phone, now)}</span>
            </div>
            <Button
              variant="secondary"
              aria-label={`Remove ${phone.name}, ${phoneNote(phone, now)}`}
              onClick={() => onRemove(phone.id)}
            >
              Remove
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

function phoneNote({ pairedAt, seenAt }: Phone, now: number): string {
  const paired = new Date(pairedAt).toLocaleDateString([], { day: "numeric", month: "long" });
  return `Paired ${paired} · seen ${now - seenAt < NOW_MS ? "just now" : clockTime(seenAt, now)}`;
}

function Step({ ring, label, note, children }: { ring: RingState; label: string; note: string; children?: ReactNode }) {
  return (
    <div className="kd-settings-row">
      <StatusRing state={ring} size={14} />
      <div className="kd-settings-text">
        <span className="kd-settings-label">{label}</span>
        {note && <span className="kd-settings-note">{note}</span>}
      </div>
      {children}
    </div>
  );
}

function AddressStep({
  address,
  onOpen,
  onAgain,
}: {
  address: PhoneState["address"];
  onOpen: () => void;
  onAgain: () => void;
}) {
  if (address.state === "works") return <Step ring="done" label="The address works" note={address.host} />;
  if (address.state === "consent") {
    return (
      <Step
        ring="waiting"
        label="Turn on HTTPS in Tailscale"
        note="Tailscale asks you once, for all your devices. It lists this computer's name in a public log of certificates."
      >
        <Button variant="primary" onClick={onOpen}>
          Open Tailscale
        </Button>
      </Step>
    );
  }
  if (address.state === "failed") {
    return (
      <Step ring="error" label="The address doesn't work" note={address.why}>
        <Button variant="secondary" onClick={onAgain}>
          Try again
        </Button>
      </Step>
    );
  }
  return (
    <Step ring="idle" label="The address" note="Tailscale gives MoonVane an address that only your own devices open." />
  );
}

function PairStep({ ready, more, onPair }: { ready: boolean; more: boolean; onPair: () => void }) {
  const ring = more ? "done" : "waiting";
  return (
    <Step
      ring={ready ? ring : "idle"}
      label={more ? "Pair another phone" : "Pair a phone"}
      note={ready ? "Shows a code that works once, for two minutes." : "Once the address works."}
    >
      {ready && (
        <Button variant={more ? "secondary" : "primary"} onClick={onPair}>
          Pair a phone
        </Button>
      )}
    </Step>
  );
}

function CodeStep({
  host,
  code: { code, until },
  now,
  onCancel,
}: {
  host: string;
  code: PairingCode;
  now: number;
  onCancel: () => void;
}) {
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <Step
      ring="waiting"
      label="Scan with the iPhone's camera"
      note={`Then add the page to the Home Screen and open it there. If it asks for a code, type ${code}. It runs out in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}.`}
    >
      <QrCode text={`https://${host}/#${code}`} />
      <Button variant="secondary" onClick={onCancel}>
        Cancel
      </Button>
    </Step>
  );
}

/** Dark on light in both themes, since a camera reads it that way. */
function QrCode({ text }: { text: string }) {
  const { data, size } = encode(text, { border: 2 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg className="kd-settings-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Code to scan">
      <path d={path} />
    </svg>
  );
}

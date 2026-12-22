// The band between the DevOps view's tabs and its content (boards offline, error and expired): why what you see is
// from an earlier read, when that was, and what helps.

import type { Work } from "@moonvane/azure-devops/protocol";
import { WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { isMac, modKey } from "../keys.js";
import "./work-band.css";

const mac = isMac();

type Synced = Extract<Work, { state: "synced" }>;

/** `at 09:12`, or `Mon 19 Jan, 09:12` when it wasn't today: a copy can be days old. */
function when(iso: string, now: number): string {
  const at = new Date(iso);
  const time = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  if (at.toDateString() === new Date(now).toDateString()) return `at ${time}`;
  return `${at.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

/** What went wrong, short: an error status without its address, any other error in its own words. */
function headOf(error: string): string {
  const status = /^Azure DevOps answered (\d{3})\b/.exec(error)?.[1];
  if (status) return `Azure DevOps answered with an error (${status}).`;
  return /[.!?]$/.test(error) ? error : `${error}.`;
}

function Band({
  tone,
  title,
  action,
  children,
}: {
  tone: "plain" | "error";
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="kd-work-band" data-tone={tone} role="status">
      {tone === "error" ? <StatusRing state="error" size={14} /> : <WifiOff size={14} aria-hidden="true" />}
      <p>
        <strong>{title}</strong> <span>{children}</span>
      </p>
      {action}
    </div>
  );
}

export function WorkBand(props: { work: Synced; now: number; onRetry: () => void; onSignIn: () => void }) {
  const { work, now, onRetry, onSignIn } = props;
  const read = `This is what was read ${when(work.at, now)}.`;
  const retry = (
    <Button variant="secondary" kbd={modKey(mac, "R")} onClick={onRetry}>
      Try again
    </Button>
  );
  if (work.signInRefused) {
    const signIn = (
      <Button variant="primary" kbd={modKey(mac, ",")} onClick={() => onSignIn()}>
        Sign in
      </Button>
    );
    return (
      <Band tone="error" title="Your Azure DevOps sign-in has run out." action={signIn}>
        {read} Nothing new is read until you sign in.
      </Band>
    );
  }
  if (work.offline) {
    return (
      <Band tone="plain" title="You are offline." action={retry}>
        {read}
      </Band>
    );
  }
  if (work.error !== null) {
    return (
      <Band tone="error" title={headOf(work.error)} action={retry}>
        {read}
        {work.next !== null && ` Next try ${when(work.next, now)}.`}
      </Band>
    );
  }
  return work.failures.map((f) => (
    <Band
      key={f.organization}
      tone="error"
      title={
        f.partial ? `Some of your items in ${f.organization} are left out.` : `${f.organization} couldn't be read.`
      }
      action={retry}
    >
      {!f.partial && "Its items are from an earlier read, or missing. "}
      {headOf(f.error)}
    </Band>
  ));
}

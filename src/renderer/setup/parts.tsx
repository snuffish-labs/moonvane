// What the steps of the guided start are made of: a mark for how a step stands, a row, and a command to run.

import { type ReactNode, useState } from "react";
import type { SetupTool } from "../../main/setup/tools.js";
import { Button } from "../../ui/components/Button.js";
import { copyText, type Report } from "../../ui/components/ReportButton.js";
import { bridge } from "../bridge.js";
import { errorText } from "../error-text.js";

export type How = "done" | "failed" | "now" | "later" | "skipped";

const SAYS: Record<How, string> = { done: "Done", failed: "Failed", now: "Now", later: "Not done", skipped: "Skipped" };

export const Mark = ({ how }: { how: How }) => (
  <>
    <svg className="kd-setup-mark" data-how={how} width={14} height={14} viewBox="0 0 12 12" aria-hidden="true">
      <circle cx="6" cy="6" r="5" />
      {how === "done" && <path d="M3.5 6.2l1.7 1.6 3.3-3.4" />}
      {how === "failed" && <path d="M4 4l4 4M8 4l-4 4" />}
      {how === "now" && <circle className="kd-setup-dot" cx="6" cy="6" r="1.6" />}
      {how === "skipped" && <path d="M3.5 6h5" />}
    </svg>
    <span className="kd-sr-only">{SAYS[how]}: </span>
  </>
);

export function Row({ how, name, children }: { how: How; name: string; children: ReactNode }) {
  return (
    <div className="kd-settings-row">
      <Mark how={how} />
      <div className="kd-settings-text">
        <span className="kd-settings-label">{name}</span>
        <span className={how === "failed" ? "kd-settings-note kd-settings-error" : "kd-settings-note"}>{children}</span>
      </div>
    </div>
  );
}

/** A button to a page in the browser. */
export const OutLink = ({ href, children }: { href: string; children: string }) => (
  <a className="kd-button" data-variant="secondary" href={href} target="_blank" rel="noreferrer">
    {children} ↗
  </a>
);

/** A command the user runs, with Copy and what else `children` holds. */
export function Command(props: {
  title: string;
  note: ReactNode;
  command: string;
  /** What another button said of its press, and what takes that away when Copy has its own to say. */
  other?: { said: Report | null; onCopy: () => void };
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState<Report | null>(null);
  const said = props.other?.said ?? copied;
  return (
    <div className="kd-setup-block">
      <span className="kd-settings-label">{props.title}</span>
      <span className="kd-settings-note">{props.note}</span>
      <div className="kd-setup-line">
        <code className="kd-setup-command">{props.command}</code>
        <Button
          variant="secondary"
          onClick={() => {
            props.other?.onCopy();
            void copyText(props.command, "Copied. Paste it in a terminal.", "the command").then(setCopied);
          }}
        >
          Copy
        </Button>
        {props.children}
      </div>
      <span className={said?.failed ? "kd-settings-note kd-settings-error" : "kd-settings-note"} role="status">
        {said?.text}
      </span>
    </div>
  );
}

/** A command that signs in, which MoonVane can open a terminal with. */
export function SignInCommand(props: { tool: SetupTool; title: string; command: string; children: ReactNode }) {
  const [failed, setFailed] = useState<Report | null>(null);
  const open = () => {
    setFailed(null);
    bridge()
      .setup.signIn(props.tool)
      .catch((err: unknown) => setFailed({ text: errorText(err), failed: true }));
  };
  return (
    <Command
      title={props.title}
      note={props.children}
      command={props.command}
      other={{ said: failed, onCopy: () => setFailed(null) }}
    >
      <Button variant="secondary" onClick={open}>
        Open in Terminal
      </Button>
    </Command>
  );
}

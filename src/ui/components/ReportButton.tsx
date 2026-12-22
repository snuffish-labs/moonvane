import { type ReactNode, useState } from "react";
import { Button } from "./Button.js";

/** What a button says once it has tried: that it worked, or why it didn't. */
export type Report = { text: string; failed: boolean };

/** Copies `text`. The answer is `done`, or why `what` couldn't be copied. */
export async function copyText(text: string, done: string, what: string): Promise<Report> {
  try {
    await navigator.clipboard.writeText(text);
    return { text: done, failed: false };
  } catch (err) {
    return { text: `Couldn't copy ${what}: ${err instanceof Error ? err.message : String(err)}`, failed: true };
  }
}

/** A button that does something, once at a time, and says beside itself whether it worked. `run` never rejects, and gives null for nothing to say. */
export function ReportButton(props: {
  label: string;
  icon?: ReactNode;
  variant: "quiet" | "secondary";
  run: () => Promise<Report | null>;
}) {
  const [report, setReport] = useState<Report | null>(null);
  const [running, setRunning] = useState(false);
  const run = async () => {
    setRunning(true);
    setReport(await props.run());
    setRunning(false);
  };
  return (
    <>
      <Button variant={props.variant} disabled={running} onClick={() => void run()}>
        {props.icon}
        {props.label}
      </Button>
      {report && (
        <span className="kd-report" data-failed={report.failed || undefined} role={report.failed ? "alert" : "status"}>
          {report.text}
        </span>
      )}
    </>
  );
}

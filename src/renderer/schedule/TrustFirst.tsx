// What Schedule asks before a session is scheduled in a folder with settings of its own (board Schedule-trust), so that no
// run stands at the trust card with nobody there.

import { useEffect, useRef } from "react";
import type { TrustAsk } from "../../shared/schedule.js";
import { Button } from "../../ui/components/Button.js";
import { Card } from "../../ui/components/Card.js";
import { CardActions } from "../../ui/components/CardActions.js";
import { useAnswerKey } from "../answer-key.js";
import { modKey } from "../keys.js";
import { counted } from "../window/sessions.js";
import "./trust-first.css";

/** "1 hook, 1 MCP server"; a folder with neither has files of words, such as CLAUDE.md. */
function has({ hooks, mcpServers, files, unreadable }: TrustAsk): string {
  const runs = [
    ...(hooks > 0 ? [counted(hooks, "hook")] : []),
    ...(mcpServers > 0 ? [counted(mcpServers, "MCP server")] : []),
  ];
  const all = runs.length > 0 ? runs : [counted(files, "file")];
  return [...all, ...(unreadable > 0 ? [`${unreadable} that couldn't be read`] : [])].join(", ");
}

export function TrustFirst(props: {
  folder: string;
  asks: TrustAsk;
  mac: boolean;
  onAnswer: (trusted: string | false) => void;
  onCancel: () => void;
}) {
  const { folder, asks, mac, onAnswer, onCancel } = props;
  const box = useRef<HTMLDivElement>(null);
  // Not a button of it: a second ↵ on Schedule would answer before you had read it.
  useEffect(() => box.current?.focus(), []);
  useEffect(() => {
    const el = box.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onCancel();
    };
    el?.addEventListener("keydown", onKey);
    return () => el?.removeEventListener("keydown", onKey);
  }, [onCancel]);
  const trust = () => onAnswer(asks.fingerprint);
  useAnswerKey(true, mac, trust);
  return (
    <div ref={box} className="kd-empty-more kd-trust-first" tabIndex={-1}>
      <Card label={`Load ${folder}'s settings in its scheduled runs?`} ring="waiting">
        <p className="kd-card-note">
          It has settings of its own: {has(asks)}. Your yes holds until they change. Without it, each run starts with
          your user settings only.
        </p>
        <CardActions className="kd-card-actions">
          <Button variant="quiet" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="secondary" onClick={() => onAnswer(false)}>
            User settings only
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} onClick={trust}>
            Trust and schedule
          </Button>
        </CardActions>
      </Card>
    </div>
  );
}

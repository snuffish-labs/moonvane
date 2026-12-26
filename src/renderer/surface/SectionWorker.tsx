// SectionWorker: the line on a surface's section that says which subagent owns it and how it does, with a note and Stop.

import type { SubagentInfo } from "@moonvane/core/protocol";
import { type DslNode, sectionOwner } from "@moonvane/dsl";
import { createContext, useContext, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { modKey } from "../keys.js";
import { AGENT_STATUS } from "./agent-status.js";

export type SurfaceWorkers = {
  list: readonly SubagentInfo[];
  stop: ((id: string) => void) | undefined;
  note: (id: string, text: string, pins: number[]) => void;
};

/** The session's subagents, for the sections they own; none where no session runs, such as History. */
export const SurfaceWorkersContext = createContext<SurfaceWorkers>({
  list: [],
  stop: undefined,
  note: () => undefined,
});

const mac = navigator.userAgent.includes("Macintosh");

/** A note to Claude about the worker: nothing the user writes reaches a subagent directly. */
function WorkerNote({
  owner,
  disabled,
  onSend,
  onClose,
}: {
  owner: string;
  disabled: boolean;
  onSend: (text: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const send = () => {
    if (!text.trim() || disabled) return;
    onSend(text);
    onClose();
  };
  return (
    <div className="kd-surf-worker-note">
      <textarea
        className="kd-sheet-message"
        aria-label={`Note to Claude about ${owner}`}
        placeholder={`Tell Claude about ${owner}`}
        value={text}
        rows={2}
        disabled={disabled}
        // biome-ignore lint/a11y/noAutofocus: it opens from the Note button, to be written in.
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Stopped here: on the surface, ⌘↵ sends the user's reply to it.
          e.stopPropagation();
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") onClose();
          else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
          else return;
          e.preventDefault();
        }}
      />
      <Button variant="secondary" kbd={modKey(mac, "↵")} disabled={disabled || !text.trim()} onClick={send}>
        Send to Claude
      </Button>
    </div>
  );
}

export function SectionWorker({ node, readOnly }: { node: DslNode; readOnly: boolean | undefined }) {
  const { list, stop, note } = useContext(SurfaceWorkersContext);
  const [writing, setWriting] = useState(false);
  const owner = sectionOwner(node);
  if (owner === null) return null;
  // A name can be used again: the newest subagent with it is the one at work.
  const worker = list.findLast((s) => s.name === owner);
  const status = worker && AGENT_STATUS[worker.status];
  const controls = worker && stop && !readOnly;
  return (
    <div className="kd-surf-worker">
      {/* Several sections can run at once, so their marks stand still. */}
      {status && (status.ring === "working" ? <Spark size={12} /> : <StatusRing state={status.ring} size={12} />)}
      <span className="kd-surf-worker-name">{status ? `${owner} · ${status.word}` : owner}</span>
      {controls && (
        <Button
          variant="quiet"
          aria-label={`Note about ${owner}`}
          aria-expanded={writing}
          onClick={() => setWriting(!writing)}
        >
          Note
        </Button>
      )}
      {controls && worker.status === "running" && (
        <Button variant="quiet" aria-label={`Stop ${owner}`} onClick={() => stop(worker.id)}>
          Stop
        </Button>
      )}
      {/* It stays while the connection is away, or what the user wrote so far would go. */}
      {worker && writing && !readOnly && (
        <WorkerNote
          owner={owner}
          disabled={!stop}
          onSend={(text) => note(worker.id, text, [])}
          onClose={() => setWriting(false)}
        />
      )}
    </div>
  );
}

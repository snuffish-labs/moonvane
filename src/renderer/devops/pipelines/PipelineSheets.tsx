// Confirmation and manual-run sheets for acting on pipelines (plan PA3, Direction A): re-run failed jobs/stages,
// cancel a running pipeline, and start a manual pipeline run with branch and optional inputs.

import type { PipelineRun, RunnablePipeline } from "@moonvane/pulls/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useEffect, useId, useState } from "react";
import type { PipelinesBridge } from "../../../shared/ipc.js";
import type { Place } from "../../../shared/place.js";
import { Button } from "../../../ui/components/Button.js";
import { errorText } from "../../error-text.js";
import { modKey } from "../../keys.js";
import { hostOf, inPlace, onGitHub } from "../host.js";
import { branchOf } from "./groups.js";

const isConfirmKey = (e: KeyboardEvent<HTMLElement>, mac: boolean) =>
  e.key === "Enter" && (mac ? e.metaKey : e.ctrlKey) && !e.altKey;

export type RunAction = { kind: "rerun" | "cancel"; run: PipelineRun };

/** Confirmation sheet for re-running failed jobs/stages or cancelling a running pipeline (decision 2233). */
export function ConfirmRunActionSheet(props: {
  action: RunAction;
  bridge: PipelinesBridge;
  mac: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { action, bridge, mac, onDone, onClose } = props;
  const { kind, run } = action;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const title = kind === "rerun" ? "Re-run failed" : "Cancel run";
  const place = onGitHub(run) ? `on ${hostOf(run)}` : `in ${hostOf(run)}`;
  const body =
    kind === "rerun"
      ? `Re-run the failed jobs or stages of this run ${place}?`
      : `Cancel this run ${place}? Running jobs will stop.`;

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const key = { organization: run.organization, project: run.project, id: run.id };
    try {
      if (kind === "rerun") await bridge.rerun(key);
      else await bridge.cancel(key);
      onDone();
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (isConfirmKey(e, mac)) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-run-sheet" aria-label={title} onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body kd-run-sheet-body">
          <p>{body}</p>
          <dl className="kd-run-sheet-facts">
            <div>
              <dt>Repository</dt>
              <dd>{onGitHub(run) ? run.organization : `${run.project} / ${run.repository}`}</dd>
            </div>
            <div>
              <dt>Pipeline</dt>
              <dd>
                {run.pipeline} · {run.number}
              </dd>
            </div>
            <div>
              <dt>Branch</dt>
              <dd>{branchOf(run)}</dd>
            </div>
          </dl>
          {error && (
            <p className="kd-run-sheet-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="kd-run-sheet-foot">
          <p className="kd-sheet-note" role="status">
            {busy ? "Sending…" : "Nothing is sent until you confirm."}
          </p>
          <Button variant="secondary" kbd="Esc" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} disabled={busy} onClick={() => void send()}>
            {title}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

type InputRow = { id: number; key: string; value: string };

const defKey = (p: RunnablePipeline) => `${p.organization}/${p.project}/${p.id}`;

function InputsEditor(props: {
  rows: readonly InputRow[];
  disabled: boolean;
  onChange: (id: number, part: "key" | "value", text: string) => void;
  onRemove: (id: number) => void;
  onAdd: () => void;
}) {
  const { rows, disabled, onChange, onRemove, onAdd } = props;
  return (
    <div className="kd-run-sheet-field">
      <div className="kd-run-sheet-row-head">
        <span>Inputs (optional)</span>
        <Button variant="quiet" disabled={disabled} onClick={onAdd}>
          Add input
        </Button>
      </div>
      {rows.map((row) => (
        <div key={row.id} className="kd-run-sheet-input-row">
          <input
            type="text"
            aria-label="Input name"
            placeholder="name"
            disabled={disabled}
            value={row.key}
            onChange={(e) => onChange(row.id, "key", e.target.value)}
          />
          <input
            type="text"
            aria-label="Input value"
            placeholder="value"
            disabled={disabled}
            value={row.value}
            onChange={(e) => onChange(row.id, "value", e.target.value)}
          />
          <Button variant="quiet" disabled={disabled} onClick={() => onRemove(row.id)}>
            Remove
          </Button>
        </div>
      ))}
    </div>
  );
}

function cleanInputsOf(rows: readonly InputRow[]): Record<string, string> | undefined {
  const entries = rows.map((r) => [r.key.trim(), r.value] as const).filter(([k]) => k.length > 0);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/** Manual pipeline run sheet: pick a workflow/pipeline, branch, and optional inputs/parameters. */
export function RunPipelineSheet(props: {
  bridge: PipelinesBridge;
  place: Place | null;
  mac: boolean;
  onDone: () => void;
  onClose: () => void;
}) {
  const { bridge, place, mac, onDone, onClose } = props;
  const selectId = useId();
  const branchId = useId();
  const [loading, setLoading] = useState(true);
  const [defs, setDefs] = useState<RunnablePipeline[]>([]);
  const [pickedKey, setPickedKey] = useState("");
  const [branch, setBranch] = useState("");
  const [rows, setRows] = useState<InputRow[]>([]);
  const [nextId, setNextId] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    bridge
      .definitions()
      .then((all) => {
        if (!alive) return;
        const shown = inPlace(all, place);
        setDefs(shown);
        if (shown[0]) {
          setPickedKey(defKey(shown[0]));
          setBranch(shown[0].defaultBranch);
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(errorText(err));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [bridge, place]);

  const picked = defs.find((d) => defKey(d) === pickedKey) ?? null;
  const cleanBranch = branch.trim();
  const canSend = !loading && !busy && picked !== null && cleanBranch.length > 0;

  const choose = (key: string) => {
    setPickedKey(key);
    const next = defs.find((d) => defKey(d) === key);
    if (next) setBranch(next.defaultBranch);
  };

  const send = async () => {
    if (!canSend || !picked) return;
    setBusy(true);
    setError(null);
    const inputs = cleanInputsOf(rows);
    try {
      await bridge.run({
        organization: picked.organization,
        project: picked.project,
        pipelineId: picked.id,
        branch: cleanBranch,
        ...(inputs ? { inputs } : {}),
      });
      onDone();
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (isConfirmKey(e, mac)) {
      e.preventDefault();
      void send();
    }
  };

  const targetNote = picked
    ? `Runs ${picked.name} in ${picked.organization.includes("/") ? picked.organization : `${picked.project} / ${picked.repository}`} on ${cleanBranch || picked.defaultBranch}.`
    : "Pick a pipeline and branch to start a run.";

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-run-sheet" aria-label="Run pipeline" onKeyDown={onKeyDown}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Run pipeline</h2>
          <Button variant="quiet" kbd="Esc" disabled={busy} onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-sheet-body kd-run-sheet-body">
          {loading && (
            <p className="kd-item-note" role="status">
              Loading pipelines…
            </p>
          )}
          {!loading && defs.length === 0 && !error && (
            <p className="kd-item-note">No runnable pipelines found{place ? ` in ${place.name}` : ""}.</p>
          )}
          {!loading && defs.length > 0 && (
            <>
              <label className="kd-run-sheet-field" htmlFor={selectId}>
                <span>Pipeline</span>
                <select id={selectId} value={pickedKey} disabled={busy} onChange={(e) => choose(e.target.value)}>
                  {defs.map((d) => (
                    <option key={defKey(d)} value={defKey(d)}>
                      {d.repository} · {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="kd-run-sheet-field" htmlFor={branchId}>
                <span>Branch</span>
                <input
                  id={branchId}
                  type="text"
                  disabled={busy}
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                />
              </label>
              <InputsEditor
                rows={rows}
                disabled={busy}
                onChange={(id, part, text) =>
                  setRows((was) => was.map((r) => (r.id === id ? { ...r, [part]: text } : r)))
                }
                onRemove={(id) => setRows((was) => was.filter((r) => r.id !== id))}
                onAdd={() => {
                  setRows((was) => [...was, { id: nextId, key: "", value: "" }]);
                  setNextId((n) => n + 1);
                }}
              />
            </>
          )}
          {error && (
            <p className="kd-run-sheet-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <footer className="kd-run-sheet-foot">
          <p className="kd-sheet-note" role="status">
            {busy ? "Starting…" : targetNote}
          </p>
          <Button variant="secondary" kbd="Esc" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" kbd={modKey(mac, "↵")} disabled={!canSend} onClick={() => void send()}>
            Run pipeline
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

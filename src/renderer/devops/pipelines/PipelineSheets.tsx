// Confirmation and manual-run sheets for acting on a pipeline (plan PA3): re-run a failed run, cancel an active run,
// or start a pipeline by hand with its branch and inputs. Nothing leaves MoonVane without explicit confirmation.

import type { PipelineDefinition, PipelineInput, PipelineRun } from "@moonvane/pulls/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useEffect, useId, useMemo, useState } from "react";
import type { PipelinesBridge } from "../../../shared/ipc.js";
import type { Place } from "../../../shared/place.js";
import { Button } from "../../../ui/components/Button.js";
import { errorText } from "../../error-text.js";
import { hostOf } from "../host.js";
import { branchOf } from "./groups.js";

export function RerunSheet(props: {
  run: PipelineRun;
  bridge: PipelinesBridge;
  onDone: () => void;
  onClose: () => void;
}) {
  const { run, bridge, onDone, onClose } = props;
  const [failedOnly, setFailedOnly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = `Re-run ${run.pipeline}?`;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await bridge.rerun(run, failedOnly);
      onDone();
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-pipeline-sheet" aria-label={title}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="secondary" kbd="Esc" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </header>
        <div className="kd-sheet-body">
          <p className="kd-sheet-note">
            <b>{run.repository}</b> · {branchOf(run)} · #{run.number} on {hostOf(run)}.
          </p>
          <fieldset className="kd-pipeline-choices" disabled={busy}>
            <legend className="kd-sr-only">What to re-run</legend>
            <label className="kd-pipeline-choice">
              <input type="radio" name="rerun-scope" checked={failedOnly} onChange={() => setFailedOnly(true)} />
              <span>Re-run failed jobs only</span>
            </label>
            <label className="kd-pipeline-choice">
              <input type="radio" name="rerun-scope" checked={!failedOnly} onChange={() => setFailedOnly(false)} />
              <span>Re-run all jobs</span>
            </label>
          </fieldset>
          {error && (
            <p className="kd-item-error" role="alert">
              Couldn't re-run: {error}
            </p>
          )}
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void confirm()}>
            {busy ? "Starting…" : "Re-run"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

export function CancelRunSheet(props: {
  run: PipelineRun;
  bridge: PipelinesBridge;
  onDone: () => void;
  onClose: () => void;
}) {
  const { run, bridge, onDone, onClose } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = `Cancel ${run.pipeline}?`;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await bridge.cancel(run);
      onDone();
      onClose();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-pipeline-sheet" aria-label={title}>
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">{title}</h2>
          <Button variant="secondary" kbd="Esc" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </header>
        <div className="kd-sheet-body">
          <p className="kd-sheet-note">
            This asks {hostOf(run)} to stop <b>{run.pipeline}</b> (#{run.number}) on <b>{branchOf(run)}</b> in{" "}
            <b>{run.repository}</b>.
          </p>
          {error && (
            <p className="kd-item-error" role="alert">
              Couldn't cancel: {error}
            </p>
          )}
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Keep running
          </Button>
          <Button variant="primary" disabled={busy} onClick={() => void confirm()}>
            {busy ? "Cancelling…" : "Cancel run"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

const defKey = (d: PipelineDefinition) => `${d.organization} ${d.project} ${d.pipelineId}`;

function defaultsOf(inputs: readonly PipelineInput[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const input of inputs) {
    if (input.default !== undefined) values[input.name] = input.default;
    else if (input.type === "boolean") values[input.name] = "false";
    else if (input.type === "choice" && input.options?.[0] !== undefined) values[input.name] = input.options[0];
    else values[input.name] = "";
  }
  return values;
}

function InputField(props: {
  input: PipelineInput;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const { input, value, disabled, onChange } = props;
  const id = useId();
  if (input.type === "boolean") {
    return (
      <div className="kd-pipeline-field">
        <label className="kd-pipeline-choice" htmlFor={id}>
          <input
            id={id}
            type="checkbox"
            checked={value === "true"}
            disabled={disabled}
            onChange={(e) => onChange(e.target.checked ? "true" : "false")}
          />
          <span>
            {input.name}
            {input.required ? " *" : ""}
          </span>
        </label>
        {input.description && <p className="kd-item-note">{input.description}</p>}
      </div>
    );
  }
  return (
    <div className="kd-pipeline-field">
      <label className="kd-pipeline-label" htmlFor={id}>
        {input.name}
        {input.required ? " *" : ""}
      </label>
      {input.type === "choice" && input.options && input.options.length > 0 ? (
        <select
          id={id}
          className="kd-pipeline-input"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        >
          {input.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          className="kd-pipeline-input"
          type={input.type === "number" ? "number" : "text"}
          value={value}
          disabled={disabled}
          required={input.required}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {input.description && <p className="kd-item-note">{input.description}</p>}
    </div>
  );
}

export function TriggerPipelineSheet(props: {
  bridge: PipelinesBridge;
  place: Place | null;
  onDone: () => void;
  onClose: () => void;
}) {
  const { bridge, place, onDone, onClose } = props;
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "failed"; error: string } | { kind: "ready"; defs: PipelineDefinition[] }
  >({ kind: "loading" });
  const [pickedKey, setPickedKey] = useState<string>("");
  const [branch, setBranch] = useState<string>("");
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const selectId = useId();
  const branchId = useId();

  useEffect(() => {
    let alive = true;
    bridge
      .definitions()
      .then((all) => {
        if (!alive) return;
        const filtered =
          place === null
            ? all
            : all.filter(
                (d) => d.repository === place.name || d.organization === place.name || d.project === place.name,
              );
        const defs = filtered.length > 0 ? filtered : all;
        setState({ kind: "ready", defs });
        const first = defs[0];
        if (first) {
          setPickedKey(defKey(first));
          setBranch(first.defaultBranch);
          setValues(defaultsOf(first.inputs));
        }
      })
      .catch((err: unknown) => {
        if (alive) setState({ kind: "failed", error: errorText(err) });
      });
    return () => {
      alive = false;
    };
  }, [bridge, place]);

  const defs = state.kind === "ready" ? state.defs : [];
  const picked = useMemo(() => defs.find((d) => defKey(d) === pickedKey) ?? null, [defs, pickedKey]);

  const selectDef = (key: string) => {
    setPickedKey(key);
    setSubmitError(null);
    const next = defs.find((d) => defKey(d) === key);
    if (next) {
      setBranch(next.defaultBranch);
      setValues(defaultsOf(next.inputs));
    }
  };

  const missingRequired =
    picked?.inputs.some((input) => input.required && (values[input.name] ?? "").trim() === "") ?? false;
  const canSubmit = !busy && picked !== null && branch.trim() !== "" && !missingRequired;

  const submit = async () => {
    if (!picked || !canSubmit) return;
    setBusy(true);
    setSubmitError(null);
    try {
      const inputs: Record<string, string> = {};
      for (const input of picked.inputs) {
        const val = values[input.name];
        if (val !== undefined && val !== "") inputs[input.name] = val;
      }
      await bridge.trigger({
        organization: picked.organization,
        project: picked.project,
        pipelineId: picked.pipelineId,
        branch: branch.trim(),
        inputs,
      });
      onDone();
      onClose();
    } catch (err) {
      setSubmitError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent className="kd-sheet kd-pipeline-sheet" aria-label="Run a pipeline">
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Run a pipeline</h2>
          <Button variant="secondary" kbd="Esc" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
        </header>
        <div className="kd-sheet-body">
          {state.kind === "loading" && <p className="kd-sheet-note">Reading pipelines…</p>}
          {state.kind === "failed" && (
            <p className="kd-item-error" role="alert">
              Couldn't read pipelines: {state.error}
            </p>
          )}
          {state.kind === "ready" && defs.length === 0 && (
            <p className="kd-sheet-note">
              No pipeline here can be started by hand. On GitHub, a workflow needs <code>workflow_dispatch</code>.
            </p>
          )}
          {picked && (
            <div className="kd-pipeline-form">
              <div className="kd-pipeline-field">
                <label className="kd-pipeline-label" htmlFor={selectId}>
                  Pipeline
                </label>
                <select
                  id={selectId}
                  className="kd-pipeline-input"
                  value={pickedKey}
                  disabled={busy}
                  onChange={(e) => selectDef(e.target.value)}
                >
                  {defs.map((d) => (
                    <option key={defKey(d)} value={defKey(d)}>
                      {d.repository} · {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="kd-pipeline-field">
                <label className="kd-pipeline-label" htmlFor={branchId}>
                  Branch
                </label>
                <input
                  id={branchId}
                  className="kd-pipeline-input"
                  type="text"
                  value={branch}
                  disabled={busy}
                  onChange={(e) => setBranch(e.target.value)}
                />
              </div>
              {picked.inputs.map((input) => (
                <InputField
                  key={input.name}
                  input={input}
                  value={values[input.name] ?? ""}
                  disabled={busy}
                  onChange={(val) => setValues((prev) => ({ ...prev, [input.name]: val }))}
                />
              ))}
            </div>
          )}
          {submitError && (
            <p className="kd-item-error" role="alert">
              Couldn't start pipeline: {submitError}
            </p>
          )}
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!canSubmit} onClick={() => void submit()}>
            {busy ? "Starting…" : "Run pipeline"}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

import type { PermissionMode } from "@moonvane/core/protocol";
import { type ReactNode, useId } from "react";
import { MODELS, MODES } from "../home/choices.js";

/** A session's model and mode, as home offers them; null keeps the user's own. */
export type Next = { model: string | null; mode: PermissionMode | null };

/** What a sheet's session starts with (the handoff sheet, New plan): the model and mode to pick, and its folder. */
export function StartsWith(props: {
  title: string;
  next: Next;
  /** The model a session starts on without a pick, in words; null while unknown. */
  defaultModel: string | null;
  folder: string;
  set: (next: Next) => void;
  children?: ReactNode;
}) {
  const { title, next, defaultModel, set } = props;
  const id = useId();
  return (
    <section className="kd-handoff-next" aria-labelledby={id}>
      <h3 id={id} className="kd-handoff-caps">
        {title}
      </h3>
      <div className="kd-handoff-chips">
        <span className="kd-select">
          <select
            className="kd-handoff-chip"
            aria-label="Model"
            value={next.model ?? ""}
            onChange={(e) =>
              set({ ...next, model: MODELS.find((m) => (m.value ?? "") === e.target.value)?.value ?? null })
            }
          >
            {MODELS.map((m) => (
              <option key={m.label} value={m.value ?? ""}>
                {m.value === null ? (defaultModel ?? m.label) : m.label}
              </option>
            ))}
          </select>
        </span>
        <span className="kd-select">
          <select
            className="kd-handoff-chip"
            aria-label="Mode"
            value={next.mode ?? ""}
            onChange={(e) => set({ ...next, mode: MODES.find((m) => m.value === e.target.value)?.value ?? null })}
          >
            <option value="">Default mode</option>
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </span>
        <span className="kd-handoff-chip">{props.folder}</span>
      </div>
      {props.children}
    </section>
  );
}

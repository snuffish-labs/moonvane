import type { PermissionMode, ProviderId } from "@moonvane/core/protocol";
import { type ReactNode, useId } from "react";
import { ANTIGRAVITY_MODELS, MODELS, MODES } from "../home/choices.js";

/** A session's model and mode, as home offers them; null keeps the user's own. */
export type Next = { model: string | null; mode: PermissionMode | null };

/** What a sheet's session starts with (the handoff sheet, New plan): the model and mode to pick, and its folder. */
export function StartsWith(props: {
  title: string;
  next: Next;
  /** The model a session starts on without a pick, in words; null while unknown. */
  defaultModel: string | null;
  /** The provider of the session to start; absent defaults to Claude. */
  provider?: ProviderId | undefined;
  folder: string;
  set: (next: Next) => void;
  children?: ReactNode;
}) {
  const { title, next, defaultModel, provider, set } = props;
  const id = useId();
  const models = provider === "antigravity" ? ANTIGRAVITY_MODELS : MODELS;
  const fallbackModel = provider === "antigravity" ? null : defaultModel;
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
              set({ ...next, model: models.find((m) => (m.value ?? "") === e.target.value)?.value ?? null })
            }
          >
            {models.map((m) => (
              <option key={m.label} value={m.value ?? ""}>
                {m.value === null ? (fallbackModel ?? m.label) : m.label}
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

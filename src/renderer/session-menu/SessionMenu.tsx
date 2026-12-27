// The session menu (plan M2, docs/design/README.md "Session menu"): the shown session's model, effort and mode, from
// the status bar. A change applies from Claude's next reply; the menu shows what the session reports in effect, so a
// refused change snaps back.

import {
  COORDINATOR_REASON,
  EFFORT_LEVELS,
  type EffortLevel,
  PERMISSION_MODES,
  READ_ONLY_REASON,
} from "@moonvane/core/protocol";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import type { SessionSettings, SettingMsg } from "../session/types.js";

const MODE_NAMES: Record<string, string> = {
  default: "Ask first",
  acceptEdits: "Accept edits",
  plan: "Plan",
  auto: "Auto",
  dontAsk: "Read-only",
};

/** What a mode changes about the approvals the user sees. */
const MODE_NOTES: Record<string, string> = {
  default: "Claude asks before each tool.",
  acceptEdits: "File edits run without an approval. Other tools still ask.",
  plan: "Claude plans and doesn't change files.",
  auto: "A classifier approves most tools. Only risky ones still ask.",
  dontAsk: READ_ONLY_REASON,
};

/** RadioGroup values are strings, so "the session's default" is the empty string there. */
const DEFAULT = "";

/**
 * The model's row in the session's list: the one picked; under Default, the list's Default row or the model running
 * (`current`). As core's SettingsController finds it, so the menu offers what the session takes.
 */
function modelRow(s: SessionSettings, current: string | null) {
  if (s.model !== null) return s.models.find((m) => m.value === s.model);
  return (
    s.models.find((m) => m.value === "default") ??
    s.models.find((m) => current !== null && (m.value === current || m.resolvedModel === current))
  );
}

/** The efforts the session takes now: its model's, else any model's. */
function effortsOf(s: SessionSettings, current: string | null): EffortLevel[] {
  const row = modelRow(s, current);
  if (row) return row.efforts;
  return EFFORT_LEVELS.filter((e) => s.models.some((m) => m.efforts.includes(e)));
}

/** A session started without a mode runs in the user's own Claude Code default, which the session doesn't report. */
const OWN_MODE = "Default mode";

/** The mode in words, unless there is none to say: Ask is the ordinary one, and a coordinator has none. */
function modeWords({ mode, coordinator }: SessionSettings): string | null {
  if (coordinator || mode === "default") return null;
  return mode === null ? OWN_MODE : (MODE_NAMES[mode] ?? mode);
}

/** What the menu says under the modes. */
function modeNote({ mode, coordinator }: SessionSettings): string | undefined {
  if (coordinator) return COORDINATOR_REASON;
  return mode === null ? "Your Claude Code settings choose the mode; pick one to set it here." : MODE_NOTES[mode];
}

/**
 * The trigger's words in the status bar: `Opus 5.5 · high · ctx 41%`. Ask goes unsaid; any other mode shows, and so
 * does the user's own default, which may be one that edits without asking.
 */
export function menuLabel(s: SessionSettings, current: string | null, context: { percent: number } | null): string {
  // Claude Code calls its Default row "Default (recommended)", and the user's settings can run another model.
  const running =
    s.model === null && current !== null
      ? s.models.find((m) => m.value !== "default" && m.resolvedModel === current)
      : undefined;
  const model = (running ?? modelRow(s, current))?.displayName ?? s.model ?? "Default model";
  return [model, s.effort, modeWords(s), context === null ? null : `ctx ${Math.round(context.percent)}%`]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Reset to my settings: Claude Code's own model and effort, and its default mode (`defaultMode`, null when unset). A
 * mode MoonVane doesn't set, such as bypassPermissions, stays as it is, and `kept` says so. A read-only session keeps its
 * mode too.
 */
export function resetTo(defaultMode: string | null, readOnly: boolean): { msgs: SettingMsg[]; kept: string | null } {
  const msgs: SettingMsg[] = [
    { type: "set-model", model: null },
    { type: "set-effort", effort: null },
  ];
  if (readOnly) return { msgs, kept: null };
  const mode = defaultMode ?? "default";
  if (!PERMISSION_MODES.some((m) => m === mode)) return { msgs, kept: mode };
  return { msgs: [...msgs, { type: "set-mode", mode }], kept: null };
}

/** One row of choices, segmented. */
function Choice(props: {
  name: string;
  /** A column for a list whose names can be long, such as the models. */
  column?: boolean;
  value: string;
  options: { value: string; label: string }[];
  disabled: boolean;
  onPick: (value: string) => void;
}) {
  const { name, value, options, disabled, onPick, column = false } = props;
  const id = `kd-session-menu-${name.toLowerCase()}`;
  return (
    <div className="kd-session-menu-row">
      <span id={id} className="kd-session-menu-name">
        {name}
      </span>
      <RadioGroup
        className="kd-segmented kd-session-menu-choices"
        data-column={column || undefined}
        aria-labelledby={id}
        value={value}
        disabled={disabled}
        onValueChange={(v) => onPick(String(v))}
      >
        {options.map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={o.value} className="kd-segment">
            <Radio value={o.value} className="kd-sr-only" />
            {o.label}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

/** The model and effort choices for a session, keeping an effort the new model doesn't take visible. */
function menuChoices(settings: SessionSettings, current: string | null) {
  const models = [
    { value: DEFAULT, label: "Default" },
    ...settings.models.filter((m) => m.value !== "default").map((m) => ({ value: m.value, label: m.displayName })),
  ];
  const efforts: { value: string; label: string }[] = effortsOf(settings, current).map((e) => ({ value: e, label: e }));
  if (settings.effort !== null && !efforts.some((e) => e.value === settings.effort))
    efforts.push({ value: settings.effort, label: `${settings.effort} (not for this model)` });
  return { models, efforts };
}

export function SessionMenu(props: {
  /** macOS: ⌘ is the shortcut key, Ctrl elsewhere. */
  mac: boolean;
  settings: SessionSettings;
  /** A review session: no Rename, and nothing that opens a teammate's code in a session that writes. */
  review?: boolean;
  /** The model the session runs, from its usage: what Default means. */
  current: string | null;
  /** How full the context window is; null before the first turn. */
  context: { percent: number } | null;
  /** Off while the session isn't running: it can't take a change. */
  live: boolean;
  change: (msg: SettingMsg) => void;
  /** Back to the user's own Claude Code settings. */
  onReset: () => void;
  /** Sends /compact, which summarises the conversation so far to free context. */
  onCompact: () => void;
  /** Opens the Rename sheet; the window's ⌘R does the same. */
  onRename: () => void;
  /** Whether the session is marked done, which turns Mark done into Mark not done. */
  done: boolean;
  /** Marks the session done, or not done when it is; the window's ⌘D does the same. */
  onMarkDone: () => void;
  /** Ends the session and takes it out of the sidebar; the window's ⌘⌫ does the same. */
  onArchive: () => void;
  /** Hands the session to a terminal; the window's ⇧⌘E does the same. */
  onBackToCli: () => void;
  /** Opens the handoff sheet; the window's ⇧⌘H does the same. */
  onHandOff: () => void;
  /** While the session starts it has nothing to hand off, so Hand off is off, as ⇧⌘H is. */
  starting: boolean;
  /** Run as phases: opens Run a phase, for this session or a new one in its folder. */
  onRunPlan: () => void;
}) {
  const { mac, settings, current, live, change, onReset, onCompact } = props;
  const chips = useKeys(mac);
  const [open, setOpen] = useState(false);
  // Hand off, Run as phases, Rename, Mark done, Back to CLI and Archive open a sheet or another session, or take this one
  // away from under the menu, so it closes first.
  const closing = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const { models, efforts } = menuChoices(settings, current);
  // A coordinator changes no file, so it has no work to hand off and can't run a phase or go back to the CLI.
  const reads = settings.readOnly || settings.coordinator === true;
  const canBackToCli = live && !settings.coordinator;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="kd-session-menu-trigger">
        <span className="kd-sr-only">Model, effort and mode:</span>
        {menuLabel(settings, current, props.context)}
      </PopoverTrigger>
      <PopoverContent className="kd-session-menu" side="top" align="end" sideOffset={4}>
        <PopoverTitle className="kd-session-menu-title">This session</PopoverTitle>
        <Choice
          name="Model"
          column
          value={settings.model ?? DEFAULT}
          options={models}
          disabled={!live}
          onPick={(v) => change({ type: "set-model", model: v || null })}
        />
        <Choice
          name="Effort"
          value={settings.effort ?? DEFAULT}
          options={[{ value: DEFAULT, label: "Default" }, ...efforts]}
          disabled={!live}
          onPick={(v) => change({ type: "set-effort", effort: EFFORT_LEVELS.find((e) => e === v) ?? null })}
        />
        {!settings.coordinator && (
          <Choice
            name="Mode"
            value={settings.mode ?? DEFAULT}
            options={PERMISSION_MODES.map((m) => ({ value: m, label: MODE_NAMES[m] ?? m }))}
            disabled={!live || settings.readOnly}
            onPick={(v) => change({ type: "set-mode", mode: v })}
          />
        )}
        <p className="kd-session-menu-note">{modeNote(settings)}</p>
        <p className="kd-session-menu-note">
          {live ? "Changes apply from Claude's next reply." : "The session isn't running, so it can't change."}
        </p>
        <div className="kd-session-menu-actions">
          {/* A coordinator runs on none of the user's settings, so there is nothing of theirs to go back to. */}
          <Button variant="secondary" disabled={!live || settings.coordinator} onClick={onReset}>
            Reset to my settings
          </Button>
          <Button variant="secondary" disabled={!live} onClick={onCompact}>
            Compact context
          </Button>
        </div>
        {!props.review && (
          <div className="kd-session-menu-actions">
            <Button
              variant="quiet"
              kbd={chips("session.handoff")}
              disabled={props.starting || reads}
              onClick={closing(props.onHandOff)}
            >
              Hand off…
            </Button>
            <Button variant="quiet" disabled={reads} onClick={closing(props.onRunPlan)}>
              Run as phases…
            </Button>
          </div>
        )}
        <div className="kd-session-menu-actions">
          {!props.review && (
            <Button variant="quiet" kbd={chips("session.rename")} onClick={closing(props.onRename)}>
              Rename
            </Button>
          )}
          <Button variant="quiet" kbd={chips("session.done")} onClick={closing(props.onMarkDone)}>
            {props.done ? "Mark not done" : "Mark done"}
          </Button>
          {!props.review && (
            <Button
              variant="quiet"
              kbd={chips("session.terminal")}
              disabled={!canBackToCli}
              onClick={closing(props.onBackToCli)}
            >
              Back to CLI
            </Button>
          )}
          <Button variant="quiet" kbd={chips("session.archive")} onClick={closing(props.onArchive)}>
            Archive
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

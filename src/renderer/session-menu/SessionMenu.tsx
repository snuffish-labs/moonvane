// The session menu (docs/design/README.md "Session menu", boards ST-menu, ST-older and ST-coordinator): the shown
// session's model, effort and mode, and what else you can do with it, from the status bar. A change applies from Claude's next reply; the menu shows what the session reports in effect, so a
// refused change snaps back.

import {
  CLAUDE_CAPABILITIES,
  EFFORT_LEVELS,
  type EffortLevel,
  type ModelOption,
  PERMISSION_MODES,
  type PermissionMode,
  type ProviderCapabilities,
  READ_ONLY_REASON,
} from "@moonvane/core/protocol";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@ui-sdk/react/menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { modelRunsAs, modeName, modeRunsAs, type RunsAs } from "../session/runs-as.js";
import type { SessionSettings, SettingMsg } from "../session/types.js";

/** What a mode changes about the approvals the user sees. */
const MODE_NOTES: Record<PermissionMode, string> = {
  default: "Claude asks before each tool.",
  acceptEdits: "File edits run without an approval. Other tools still ask.",
  plan: "Claude plans and doesn't change files.",
  auto: "A classifier approves most tools. Only risky ones still ask.",
};

/** RadioGroup values are strings, so "the session's default" is the empty string there. */
const DEFAULT = "";

/**
 * The model's row in the session's list: the one picked; under Default, the model running (`current`), else the
 * list's Default row. As core's SettingsController finds it, so the menu offers what the session takes.
 */
function modelRow(s: SessionSettings, current: string | null) {
  if (s.model !== null) return s.models.find((m) => m.value === s.model);
  return (
    s.models.find(
      (m) => m.value !== "default" && current !== null && (m.value === current || m.resolvedModel === current),
    ) ?? s.models.find((m) => m.value === "default")
  );
}

/** The efforts the session takes now: its model's, else any model's. */
function effortsOf(s: SessionSettings, current: string | null): EffortLevel[] {
  const row = modelRow(s, current);
  if (row) return row.efforts;
  return EFFORT_LEVELS.filter((e) => s.models.some((m) => m.efforts.includes(e)));
}

/** A session started without a mode runs in the user's own Claude Code default, which it doesn't report until its first turn. */
const OWN_MODE = "Default mode";

const both = ({ picked, runs }: RunsAs) => `${picked} → ${runs}`;

/** The mode in words, unless there is none to say: Ask is the ordinary one, and a coordinator has none. */
function modeWords(s: SessionSettings): string | null {
  if (s.coordinator) return null;
  const other = modeRunsAs(s);
  if (other) return both(other);
  // The user's own default has a name once Claude Code has said which it is.
  const mode = s.mode ?? s.runsIn;
  if (mode === undefined) return OWN_MODE;
  return mode === "default" ? null : modeName(mode);
}

/** Why the mode is as it is, when that isn't the user's pick here. */
function modeNote({ mode, coordinator, readOnly }: SessionSettings): string | null {
  if (coordinator) return null;
  if (readOnly) return READ_ONLY_REASON;
  return mode === null ? "Your Claude Code settings choose the mode; pick one to set it here." : null;
}

/**
 * The trigger's words in the status bar: `Opus 5.5 · high · ctx 41%`. Ask goes unsaid; any other mode shows, and so
 * does the user's own default, which may be one that edits without asking. What runs in place of a pick stands after it:
 * `Haiku 5.5 → Sonnet 5.6 · Plan`.
 */
export function menuLabel(
  s: SessionSettings,
  current: string | null,
  context: { percent: number } | null,
  capabilities: ProviderCapabilities = CLAUDE_CAPABILITIES,
): string {
  const other = modelRunsAs(s);
  const model = other ? both(other) : (modelRow(s, current)?.displayName ?? s.model ?? "Default model");
  return [
    model,
    capabilities.effort ? s.effort : null,
    modeWords(s),
    context === null ? null : `ctx ${Math.round(context.percent)}%`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Reset to my settings: Claude Code's own model and effort, and its default mode (`defaultMode`, null when unset). A
 * mode MoonVane doesn't set, such as bypassPermissions, stays as it is, and `kept` says so. A read-only session keeps its
 * mode too.
 */
export function resetTo(
  defaultMode: string | null,
  readOnly: boolean,
  capabilities: ProviderCapabilities = CLAUDE_CAPABILITIES,
): { msgs: SettingMsg[]; kept: string | null } {
  const msgs: SettingMsg[] = [
    { type: "set-model", model: null },
    ...(capabilities.effort ? ([{ type: "set-effort", effort: null }] as const) : []),
  ];
  if (readOnly) return { msgs, kept: null };
  const mode = defaultMode ?? "default";
  if (!PERMISSION_MODES.some((m) => m === mode)) return { msgs, kept: mode };
  return { msgs: [...msgs, { type: "set-mode", mode, own: true }], kept: null };
}

/** One row of choices, segmented. */
function Choice(props: {
  name: string;
  value: string;
  options: { value: string; label: string; title?: string }[];
  disabled: boolean;
  onPick: (value: string) => void;
}) {
  const { name, value, options, disabled, onPick } = props;
  const id = `kd-session-menu-${name.toLowerCase()}`;
  return (
    <div className="kd-session-menu-row">
      <span id={id} className="kd-session-menu-name">
        {name}
      </span>
      <RadioGroup
        className="kd-segmented kd-session-menu-choices"
        aria-labelledby={id}
        value={value}
        disabled={disabled}
        onValueChange={(v) => onPick(String(v))}
      >
        {options.map((o) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={o.value} className="kd-segment" title={o.title}>
            <Radio value={o.value} className="kd-sr-only" />
            {o.label}
          </label>
        ))}
      </RadioGroup>
    </div>
  );
}

const Tick = ({ on }: { on: boolean }) => (
  <span className="kd-session-menu-tick" aria-hidden="true">
    {on && "✓"}
  </span>
);

/** At the end of a model's row: what it is for, or what runs in its place now. */
function Note({ note, runsAs }: { note: string | null; runsAs: RunsAs | null }) {
  const says = runsAs ? `Runs as ${runsAs.runs} now` : note;
  if (!says) return null;
  return (
    <span className="kd-session-menu-note" data-runs-as={runsAs ? "" : undefined} title={says}>
      {says}
    </span>
  );
}

/** The models: Default and the ones in Claude Code's short list, each with what it is for, and the older ones in a menu beside. */
function Models(props: {
  models: ModelOption[];
  picked: string | null;
  /** What Default stands for; null while it isn't known. */
  defaultNote: string | null;
  /** What runs in place of the picked one. */
  runsAs: RunsAs | null;
  disabled: boolean;
  onPick: (model: string | null) => void;
}) {
  const { picked, runsAs, disabled, onPick } = props;
  const named = props.models.filter((m) => m.value !== "default");
  const older = named.filter((m) => m.older);
  const old = older.find((m) => m.value === picked);
  const rows = [
    { value: DEFAULT, label: "Default", note: props.defaultNote },
    ...named.filter((m) => !m.older).map((m) => ({ value: m.value, label: m.displayName, note: m.description })),
  ];
  return (
    <div className="kd-session-menu-models">
      <span id="kd-session-menu-model" className="kd-session-menu-name">
        Model
      </span>
      <RadioGroup
        className="kd-session-menu-choices"
        aria-labelledby="kd-session-menu-model"
        value={picked ?? DEFAULT}
        disabled={disabled}
        onValueChange={(v) => onPick(String(v) || null)}
      >
        {rows.map((m) => (
          // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
          <label key={m.value} className="kd-session-menu-item">
            <Radio value={m.value} className="kd-sr-only" />
            <Tick on={m.value === (picked ?? DEFAULT)} />
            <b>{m.label}</b>
            <Note note={m.note} runsAs={m.value === picked ? runsAs : null} />
          </label>
        ))}
      </RadioGroup>
      {older.length > 0 && (
        <Menu>
          <MenuTrigger className="kd-session-menu-item" disabled={disabled} data-picked={old ? "" : undefined}>
            <Tick on={old !== undefined} />
            <span>Older models</span>
            <span className="kd-session-menu-hint">
              {old ? (runsAs ? both(runsAs) : old.displayName) : older.length}
            </span>
            <span aria-hidden="true">›</span>
          </MenuTrigger>
          <MenuContent
            className="kd-ctx kd-session-menu-older"
            aria-label="Older models"
            side="left"
            align="end"
            sideOffset={8}
            // The menu is over the window, whose own keys these would be too.
            onKeyDown={(e) => {
              if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
            }}
          >
            <MenuRadioGroup<string> value={old?.value ?? ""} onValueChange={onPick}>
              {older.map((m) => (
                <MenuRadioItem
                  key={m.value}
                  className="kd-ctx-item"
                  value={m.value}
                  label={m.displayName}
                  closeOnSelect
                >
                  <span className="kd-ctx-label">{m.displayName}</span>
                  {m === old && <span aria-hidden="true">✓</span>}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
      )}
    </div>
  );
}

/** One thing to do with the session: its name, and its key or a word on it at the row's end. */
function Act(props: {
  name: string;
  hint?: string;
  kbd?: string;
  destructive?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="kd-session-menu-item"
      data-destructive={props.destructive}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span>{props.name}</span>
      {props.hint && <span className="kd-session-menu-hint">{props.hint}</span>}
      {props.kbd && <Kbd keys={props.kbd} />}
    </button>
  );
}

/** The efforts to pick from, keeping one the new model doesn't take visible. */
function effortChoices(settings: SessionSettings, current: string | null) {
  const efforts: { value: string; label: string }[] = effortsOf(settings, current).map((e) => ({ value: e, label: e }));
  if (settings.effort !== null && !efforts.some((e) => e.value === settings.effort))
    efforts.push({ value: settings.effort, label: `${settings.effort} (not for this model)` });
  return [{ value: DEFAULT, label: "Default" }, ...efforts];
}

/** The model Claude Code gives a session on none of the user's settings: the name of what its Default row runs. */
function ownDefault(models: ModelOption[]): string | null {
  const row = models.find((m) => m.value === "default");
  if (!row?.resolvedModel) return null;
  return models.find((m) => m !== row && m.resolvedModel === row.resolvedModel)?.displayName ?? null;
}

/** Under the modes: the one that runs in place of the picked one, and why it can't be, or isn't, your pick here. */
function ModeNotes({ settings }: { settings: SessionSettings }) {
  const other = modeRunsAs(settings);
  const why = modeNote(settings);
  return (
    <>
      {other && (
        <p className="kd-session-menu-applies" data-runs-as="">
          Runs as {other.runs} now.
        </p>
      )}
      {why && <p className="kd-session-menu-applies">{why}</p>}
    </>
  );
}

/** The folders, where they can change: a coordinator gets its on its own page, and a read-only session reads only its own. */
const Folders = ({ own, children }: { own: boolean; children: ReactNode }) =>
  children && !own ? <div className="kd-session-menu-group">{children}</div> : null;

/** What it can do that is kept on this computer, or goes on in a terminal here. */
function ItsOwn(
  props: Pick<SessionMenuProps, "review" | "done" | "live" | "onRename" | "onMarkDone" | "onBackToCli"> & {
    chips: ReturnType<typeof useKeys>;
    closing: (fn: () => void) => () => void;
    coordinator: boolean;
    backToCli: boolean;
  },
) {
  const { chips, closing } = props;
  return (
    <div className="kd-session-menu-group">
      {!props.review && <Act name="Rename" kbd={chips("session.rename")} onClick={closing(props.onRename)} />}
      <Act
        name={props.done ? "Mark not done" : "Mark done"}
        kbd={chips("session.done")}
        onClick={closing(props.onMarkDone)}
      />
      {!props.review && !props.coordinator && props.backToCli && (
        <Act
          name="Back to CLI"
          kbd={chips("session.terminal")}
          disabled={!props.live}
          onClick={closing(props.onBackToCli)}
        />
      )}
    </div>
  );
}

interface SessionMenuProps {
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
  /** The model and effort in the settings the session loaded, in words; null when Claude Code can't say. */
  askDefault: () => Promise<string | null>;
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
  /** The menu of the folders it works in (`FoldersMenu`); none for a coordinator and a read-only session. */
  folders?: ReactNode;
  /** Capability flags reported by the session's provider; defaults to Claude's capabilities. */
  capabilities?: ProviderCapabilities;
  /** It is on your own server, by its name: your settings and the terminal are of this computer. */
  server?: string | undefined;
}

/** Compact context, Hand off and Run as phases, gated by provider capabilities and session kind. */
function HandoffGroup(props: {
  capabilities: ProviderCapabilities;
  settings: SessionSettings;
  coordinator: boolean;
  there: boolean;
  context: { percent: number } | null;
  live: boolean;
  starting: boolean;
  chips: ReturnType<typeof useKeys>;
  closing: (fn: () => void) => () => void;
  onCompact: () => void;
  onHandOff: () => void;
  onRunPlan: () => void;
}) {
  const { capabilities, settings, coordinator, there, chips, closing } = props;
  const offersPlan = !settings.readOnly && !coordinator && !there;
  if (!capabilities.compactHooks && !offersPlan) return null;
  return (
    <div className="kd-session-menu-group">
      {capabilities.compactHooks && (
        <Act
          name="Compact context"
          {...(props.context && { hint: `${Math.round(props.context.percent)}% full` })}
          disabled={!props.live}
          onClick={props.onCompact}
        />
      )}
      {offersPlan && (
        <>
          <Act
            name="Hand off…"
            kbd={chips("session.handoff")}
            disabled={props.starting}
            onClick={closing(props.onHandOff)}
          />
          <Act name="Run as phases…" onClick={closing(props.onRunPlan)} />
        </>
      )}
    </div>
  );
}

function SessionChoices({
  capabilities,
  settings,
  current,
  live,
  coordinator,
  canReset,
  change,
  onReset,
}: {
  capabilities: ProviderCapabilities;
  settings: SessionSettings;
  current: string | null;
  live: boolean;
  coordinator: boolean;
  canReset: boolean;
  change: SessionMenuProps["change"];
  onReset: () => void;
}) {
  return (
    <div className="kd-session-menu-group">
      {capabilities.effort && (
        <Choice
          name="Effort"
          value={settings.effort ?? DEFAULT}
          options={effortChoices(settings, current)}
          disabled={!live}
          onPick={(v) => change({ type: "set-effort", effort: EFFORT_LEVELS.find((e) => e === v) ?? null })}
        />
      )}
      {!coordinator && (
        <Choice
          name="Mode"
          value={settings.mode ?? DEFAULT}
          options={PERMISSION_MODES.map((m) => ({ value: m, label: modeName(m), title: MODE_NOTES[m] }))}
          disabled={!live || settings.readOnly}
          onPick={(v) => change({ type: "set-mode", mode: v })}
        />
      )}
      <ModeNotes settings={settings} />
      <p className="kd-session-menu-applies">
        {live ? "From Claude's next reply." : "The session isn't running, so it can't change."}
        {/* A coordinator runs on none of the user's settings, so there is nothing of theirs to go back to. */}
        {canReset && (
          <>
            {" "}
            <button type="button" className="kd-session-menu-reset" onClick={onReset}>
              Reset to my settings
            </button>
          </>
        )}
      </p>
    </div>
  );
}

export function SessionMenu(props: SessionMenuProps) {
  const { mac, settings, current, live, change, onReset, onCompact } = props;
  const capabilities = props.capabilities ?? CLAUDE_CAPABILITIES;
  const chips = useKeys(mac);
  const [open, setOpen] = useState(false);
  // Hand off, Run as phases, Rename, Mark done, Back to CLI and Archive open a sheet or another session, or take this one
  // away from under the menu, so it closes first.
  const closing = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const coordinator = settings.coordinator === true;
  // A coordinator and a read-only session load none of the user's settings.
  const own = coordinator || settings.readOnly;
  const there = props.server !== undefined;
  const [fromSettings, setFromSettings] = useState<string | null>(null);
  const askDefault = useEffectEvent(props.askDefault);
  // Asked each time the menu opens, since the settings can change while the session runs.
  useEffect(() => {
    if (!open || !live || own || there) return;
    let gone = false;
    const say = (note: string | null) => {
      if (!gone) setFromSettings(note);
    };
    askDefault().then(
      (said) => say(said && `${said}, from your settings`),
      (err: unknown) => say(`Couldn't read your settings: ${errorText(err)}`),
    );
    return () => {
      gone = true;
    };
  }, [open, live, own, there]);
  const defaultNote = own ? ownDefault(settings.models) : fromSettings;
  const canReset = live && !coordinator && !there;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="kd-session-menu-trigger"
        data-runs-as={modelRunsAs(settings) || modeRunsAs(settings) ? "" : undefined}
      >
        <span className="kd-sr-only">{capabilities.effort ? "Model, effort and mode:" : "Model and mode:"}</span>
        {menuLabel(settings, current, props.context, capabilities)}
      </PopoverTrigger>
      <PopoverContent className="kd-session-menu" side="top" align="end" sideOffset={4}>
        <PopoverTitle className="kd-sr-only">This session</PopoverTitle>
        <Models
          models={settings.models}
          picked={settings.model}
          defaultNote={defaultNote}
          runsAs={modelRunsAs(settings)}
          disabled={!live}
          onPick={(model) => change({ type: "set-model", model })}
        />
        <SessionChoices {...{ capabilities, settings, current, live, coordinator, canReset, change, onReset }} />
        <Folders own={own || there || !capabilities.extraFolders}>{props.folders}</Folders>
        <HandoffGroup
          {...{ capabilities, settings, coordinator, there, live, chips, closing, onCompact }}
          context={props.context}
          starting={props.starting}
          onHandOff={props.onHandOff}
          onRunPlan={props.onRunPlan}
        />
        {!there && <ItsOwn {...props} {...{ chips, closing, coordinator }} backToCli={capabilities.backToCli} />}
        <div className="kd-session-menu-group">
          <Act
            name={there ? `Stop on ${props.server}` : "Archive"}
            kbd={chips("session.archive")}
            destructive
            onClick={closing(props.onArchive)}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

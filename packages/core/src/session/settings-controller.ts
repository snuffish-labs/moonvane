import { modelKey } from "../claude-code/default-model.js";
import {
  COORDINATOR_REASON,
  EFFORT_LEVELS,
  type EffortLevel,
  type ModelOption,
  PERMISSION_MODES,
  type PermissionMode,
  READ_ONLY_REASON,
  type StartsWithMsg,
} from "../protocol.js";
import { READ_ONLY_OPTIONS } from "../read-only/read-only.js";
import {
  AGENT_STOPPED,
  type ErrorMsg,
  replyError,
  type SessionAgent,
  type SessionClient,
  type SessionControl,
} from "./hub-core.js";

/**
 * The switcher's values in effect. null means "Default": the model, effort or mode from the user's
 * settings. A change the SDK refused is never in them; what it took but runs as another stands apart (`answeredBy`, `runsIn`).
 */
export type SessionSettings = {
  model: string | null;
  effort: EffortLevel | null;
  mode: string | null;
  /** The model that last answered since `model` was picked, by its full id: it can be another one. */
  answeredBy?: string;
  /** The mode Claude Code says it runs in, while that isn't `mode`: it leaves Auto by itself for a model without it. */
  runsIn?: string;
  models: ModelOption[];
  /** The session only reads, for good: its mode can't change. */
  readOnly: boolean;
  /** The session is a coordinator: no tool of its asks, so its mode can't change either. */
  coordinator?: true;
};

export type SettingsMsg =
  | { type: "set-model"; model: string | null }
  /** `own`: it is the user's own default, which a restart then reads again. */
  | { type: "set-mode"; mode: string; own?: true }
  | { type: "set-effort"; effort: string | null };

export type SettingsBroadcastMsg = { type: "session-settings"; settings: SessionSettings };

export type SettingsInitial = {
  model?: string | null | undefined;
  effort?: EffortLevel | null | undefined;
  mode?: string | null | undefined;
  readOnly?: boolean | undefined;
  coordinator?: boolean | undefined;
};

export type SettingsHub = {
  agent: () => SessionAgent | null;
  broadcast: (msg: SettingsBroadcastMsg) => void;
  usageModel: () => string | null;
  /** The mode a restart goes on in; null is the user's own default. */
  keepMode: (mode: string | null) => void;
  /** The effort that a session goes on with when MoonVane moves it to a new build. */
  keepEffort: (effort: EffortLevel | null) => void;
};

/** The model, effort and permission-mode switcher. Values carry over to the next session. */
export class SettingsController {
  private settings: SessionSettings;
  private changing: Promise<void> = Promise.resolve();
  /** The model a resumed conversation ran on last, by its full id. */
  private ranOn: string | null = null;
  /** The model in effect is only the row found for `ranOn`: nobody picked it. */
  private found = false;
  /** The settings when Claude went into Plan. */
  private beforePlan: SessionSettings | null = null;
  /** Changes asked for that have no answer yet. */
  private pending = 0;

  constructor(
    private hub: SettingsHub,
    initial: SettingsInitial = {},
  ) {
    const readOnly = initial.readOnly ?? false;
    const coordinator = initial.coordinator ?? false;
    this.settings = {
      model: initial.model ?? null,
      effort: initial.effort ?? null,
      mode: readOnly || coordinator ? READ_ONLY_OPTIONS.permissionMode : (initial.mode ?? null),
      models: [],
      readOnly,
      ...(coordinator ? { coordinator } : {}),
    };
  }

  /** The switcher's values in effect: main starts the next session with them. */
  current(): SessionSettings {
    return { ...this.settings, models: [...this.settings.models] };
  }

  /** Resolves once Claude Code has answered every change asked for so far. */
  settled(): Promise<void> {
    return this.changing;
  }

  private broadcast(): void {
    this.hub.broadcast({ type: "session-settings", settings: this.current() });
  }

  /** The model the user picked; null when Claude Code chose, also for one a resumed session goes on with. */
  picked(): string | null {
    return this.found ? null : this.settings.model;
  }

  /** Claude Code says the mode it runs in, and the one `before`; null for the first it says. */
  runsInMode(mode: string, before: string | null): void {
    const was = this.settings;
    const { beforePlan } = this;
    // Claude goes in and out of Plan with your approval, so that is a pick of yours too.
    const planned = before !== null && (before === "plan" || mode === "plan");
    if (mode === "plan" && planned) this.beforePlan = was;
    if (before === "plan" && beforePlan?.runsIn === mode) this.setMode(beforePlan.mode, mode);
    // What your own default was, Claude Code said before it left it.
    else this.setMode(planned ? mode : (was.mode ?? before), mode);
    if (planned) this.hub.keepMode(this.settings.mode);
    this.report();
  }

  private setMode(picked: string | null, runsIn: string): void {
    const { runsIn: _, ...settings } = this.settings;
    this.settings = { ...settings, mode: picked, ...(runsIn !== picked && { runsIn }) };
  }

  /** The model that answers. Said only beside one that was picked: Claude Code chose the others itself. */
  answeredBy(model: string): void {
    if (this.picked() === null || model === this.settings.answeredBy) return;
    this.settings = { ...this.settings, answeredBy: model };
    this.report();
  }

  /** Tells the window, unless a change is under way: it takes the next settings for the answer to that, which has this too. */
  private report(): void {
    if (this.pending === 0) this.broadcast();
  }

  goesOnWith(model: string | null): void {
    this.ranOn = model;
  }

  /** The list's row for the model a resumed session goes on with; null for the default, and for one no single row is. */
  private resumedModel(models: ModelOption[]): string | null {
    const { ranOn } = this;
    if (ranOn === null) return null;
    const same = models.filter((m) => m.resolvedModel !== null && modelKey(m.resolvedModel) === modelKey(ranOn));
    if (same.some((m) => m.value === "default")) return null;
    // A stored message doesn't say `[1m]`, so the row without it is the likelier of two.
    const row = same.find((m) => m.resolvedModel === ranOn) ?? (same.length === 1 ? same[0] : undefined);
    return row?.value ?? null;
  }

  /** The SDK's model list, once per agent; an older CLI without it leaves the menu at Default. */
  async loadModels(agent: SessionAgent): Promise<ModelOption[]> {
    if (!agent.control) return [];
    if (this.settings.models.length) return this.settings.models;
    const models = await agent.control.models();
    if (this.hub.agent() === agent) {
      const resumed = this.settings.model === null ? this.resumedModel(models) : null;
      this.found = resumed !== null;
      this.settings = { ...this.settings, models, model: this.settings.model ?? resumed };
      this.broadcast();
    }
    return models;
  }

  /** Effort levels the model takes; for Default, the running model's, else the default row's, else any model's. */
  private effortsFor(model: string | null, models: ModelOption[]): EffortLevel[] {
    const current = this.hub.usageModel();
    const row =
      model !== null
        ? models.find((m) => m.value === model)
        : (models.find((m) => current !== null && (m.value === current || m.resolvedModel === current)) ??
          models.find((m) => m.value === "default"));
    if (row) return row.efforts;
    return EFFORT_LEVELS.filter((e) => models.some((m) => m.efforts.includes(e)));
  }

  private async applyModel(agent: SessionAgent, control: SessionControl, model: unknown): Promise<void> {
    if (model !== null) {
      if (typeof model !== "string") throw new Error("model must be text");
      const models = await this.loadModels(agent);
      if (!models.some((m) => m.value === model)) throw new Error(`Unknown model: ${model.slice(0, 80)}`);
    }
    await control.setModel(model);
    this.pickedModel(model);
  }

  /** Sets what was picked for a session that isn't sent yet: as with a start, Claude Code says whether it knows the model. */
  startsWith(picked: Pick<StartsWithMsg, "mode" | "model">): Promise<void> {
    const change = this.setPicked(picked).finally(() => this.broadcast());
    this.changing = Promise.all([this.changing, change.catch(() => undefined)]).then(() => undefined);
    return change;
  }

  private async setPicked({ mode, model }: Pick<StartsWithMsg, "mode" | "model">): Promise<void> {
    const control = this.hub.agent()?.control;
    if (!control) throw new Error(AGENT_STOPPED);
    // Both at once: a message sent while the first is answered would go before the second.
    await Promise.all([
      model !== undefined && control.setModel(model).then(() => this.pickedModel(model)),
      mode !== undefined && this.applyMode(control, mode, false),
    ]);
  }

  /** What the user sent. `/model haiku` is a pick as the menu's is, but for that Claude Code itself makes the change. */
  sent(text: string): void {
    const named = /^\/model\s+(\S+)$/.exec(text.trim())?.[1];
    if (!this.settings.models.some((m) => m.value === named)) return;
    this.pickedModel(named === "default" ? null : (named ?? null));
    this.report();
  }

  private pickedModel(model: string | null): void {
    this.found = false;
    const { answeredBy: _, ...settings } = this.settings;
    this.settings = { ...settings, model };
  }

  private async applyMode(control: SessionControl, mode: unknown, own: boolean): Promise<void> {
    if (typeof mode !== "string" || !(PERMISSION_MODES as readonly string[]).includes(mode)) {
      throw new Error(`mode must be one of: ${PERMISSION_MODES.join(", ")}`);
    }
    const inEffect = await control.setMode(mode as PermissionMode);
    // Which model answers can go by the mode.
    const { answeredBy: _, ...settings } = this.settings;
    this.settings = settings;
    this.beforePlan = null;
    this.setMode(mode, inEffect);
    this.hub.keepMode(own ? null : mode);
  }

  private async applyEffort(agent: SessionAgent, control: SessionControl, effort: unknown): Promise<void> {
    if (effort !== null) {
      if (typeof effort !== "string" || !(EFFORT_LEVELS as readonly string[]).includes(effort)) {
        throw new Error(`effort must be one of: ${EFFORT_LEVELS.join(", ")}`);
      }
      const allowed = this.effortsFor(this.settings.model, await this.loadModels(agent));
      if (!allowed.includes(effort as EffortLevel)) {
        throw new Error(
          `This model does not take effort ${effort}${allowed.length ? ` (it takes ${allowed.join(", ")})` : ""}.`,
        );
      }
    }
    await control.setEffort(effort as EffortLevel | null);
    this.settings = { ...this.settings, effort: effort as EffortLevel | null };
    this.hub.keepEffort(this.settings.effort);
  }

  /**
   * set-model, set-mode, set-effort: checked here, applied through the SDK, and broadcast as the value
   * in effect. A field changes only once the SDK took it, so when the SDK refuses there is nothing to
   * undo: every tab gets the values in effect back with the error. (Putting back a copy taken before the
   * await would also undo a change another call made meanwhile.)
   */
  change(client: SessionClient<ErrorMsg>, msg: SettingsMsg): Promise<void> {
    const change = this.apply(client, msg);
    this.changing = Promise.all([this.changing, change]).then(() => undefined);
    return change;
  }

  private async apply(client: SessionClient<ErrorMsg>, msg: SettingsMsg): Promise<void> {
    const agent = this.hub.agent();
    this.pending++;
    try {
      if (msg.type === "set-mode" && this.settings.readOnly) throw new Error(READ_ONLY_REASON);
      if (msg.type === "set-mode" && this.settings.coordinator) throw new Error(COORDINATOR_REASON);
      if (!agent?.control) throw new Error("Wait for Claude Code to start.");
      if (agent.isClosed) throw new Error(AGENT_STOPPED);
      const control = agent.control;
      if (msg.type === "set-model") await this.applyModel(agent, control, msg.model);
      else if (msg.type === "set-mode") await this.applyMode(control, msg.mode, msg.own === true);
      else await this.applyEffort(agent, control, msg.effort);
      this.pending--;
      this.broadcast();
    } catch (e) {
      this.pending--;
      this.broadcast();
      replyError(client, e);
    }
  }
}

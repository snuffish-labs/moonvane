// vc's own MCP tools. The card broker itself is in @kladler/core.

export const SHOW_SCREEN_TOOL = "mcp__vc__show_screen";
export const SUBMIT_CONTRACT_TOOL = "mcp__vc__submit_contract";
export const COMPARE_SCREEN_TOOL = "mcp__vc__compare_screen";
/** The mixed-pick gate's waiver: its handler asks the user on its own card, so the call itself needs none. */
export const SKIP_COMBINED_MOCKUP_TOOL = "mcp__vc__skip_combined_mockup";
export const UPDATE_SCREEN_TOOL = "mcp__vc__update_screen";
/** Opens a local app in the Live pane: its handler asks for each new origin on the app's own card. */
export const OPEN_LIVE_TOOL = "mcp__vc__open_live";
export const WHY_TOOL = "mcp__vc__why";
/** A skill's note in the session folder: a skill and slug, never a path. */
export const SAVE_SKILL_RECORD_TOOL = "mcp__vc__save_skill_record";
export const READ_SKILL_RECORD_TOOL = "mcp__vc__read_skill_record";
/** A2UI surfaces (experimental): checked A2UI data in vc's own pane, never code. */
export const SHOW_SURFACE_TOOL = "mcp__vc__show_surface";
export const UPDATE_SURFACE_TOOL = "mcp__vc__update_surface";
/** Tells Klådler a phase of the plan it runs is done (plan M4, HO2c): Klådler checks it on its own. */
export const PHASE_DONE_TOOL = "mcp__vc__phase_done";
/** The app's own tools: allowed without a card, but only from the in-process server (source "sdk"). */
export const AUTO_ALLOWED_TOOLS: ReadonlySet<string> = new Set([SHOW_SCREEN_TOOL, UPDATE_SCREEN_TOOL, SUBMIT_CONTRACT_TOOL, COMPARE_SCREEN_TOOL, SKIP_COMBINED_MOCKUP_TOOL, WHY_TOOL, OPEN_LIVE_TOOL, SAVE_SKILL_RECORD_TOOL, READ_SKILL_RECORD_TOOL, SHOW_SURFACE_TOOL, UPDATE_SURFACE_TOOL, PHASE_DONE_TOOL]);

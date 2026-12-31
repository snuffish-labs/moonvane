// @vitest-environment jsdom

import type { EffortLevel } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionSettings } from "../../../src/renderer/session/types.js";
import "../../helpers/setup-ui-sdk.js";
import { RenameSheet } from "../../../src/renderer/session-menu/RenameSheet.js";
import { menuLabel, resetTo, SessionMenu } from "../../../src/renderer/session-menu/SessionMenu.js";
import { nameOf } from "../../../src/renderer/window/sessions.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(cleanup);

const settings: SessionSettings = {
  model: null,
  effort: null,
  mode: "default",
  readOnly: false,
  models: [
    { value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null, efforts: ["low", "high"] },
    { value: "sonnet", displayName: "Sonnet 5.5", description: "", resolvedModel: null, efforts: ["low"] },
  ],
};

/** What the user's own Claude Code settings start a session on. */
const askDefault = async () => "Opus 5.6 · high";

function menu(live = true, over: Partial<SessionSettings> = {}, review = false, server?: string) {
  const change = vi.fn();
  render(
    <SessionMenu
      mac
      settings={{ ...settings, ...over }}
      review={review}
      server={server}
      current="claude-opus-5-5"
      context={null}
      live={live}
      change={change}
      askDefault={askDefault}
      onReset={vi.fn()}
      onCompact={vi.fn()}
      onRename={vi.fn()}
      done={false}
      onMarkDone={vi.fn()}
      onArchive={vi.fn()}
      onBackToCli={vi.fn()}
      onHandOff={vi.fn()}
      starting={false}
      onRunPlan={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Model, effort and mode/ }));
  return change;
}

describe("the session menu", () => {
  it("offers a review session no Rename, and no way to a session that writes", () => {
    menu(true, { mode: "dontAsk", readOnly: true }, true);
    for (const name of [/^Rename/, /^Hand off/, /^Run as phases/, /^Back to CLI/])
      expect(screen.queryByRole("button", { name })).toBeNull();
    for (const name of [/^Mark done/, /^Archive/, /^Compact context/])
      expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("has for one on your own server what works there, and nothing of this computer", () => {
    menu(true, {}, false, "north");
    for (const name of [/^Rename/, /^Hand off/, /^Run as phases/, /^Back to CLI/, /^Mark done/, /^Archive/, /^Reset/])
      expect(screen.queryByRole("button", { name })).toBeNull();
    for (const name of [/^Stop on north/, /^Compact context/])
      expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Mode" })).toBeTruthy();
  });

  it("names the model, effort and context in effect, and the mode only when it isn't Ask first", () => {
    expect(menuLabel(settings, null, null)).toBe("Opus 5.5");
    expect(menuLabel({ ...settings, effort: "high" }, null, { percent: 41.4 })).toBe("Opus 5.5 · high · ctx 41%");
    expect(menuLabel({ ...settings, model: "sonnet", effort: "low", mode: "plan" }, null, { percent: 7 })).toBe(
      "Sonnet 5.5 · low · Plan · ctx 7%",
    );
    menu(true);
    const modes = screen.getByRole("radiogroup", { name: "Mode" });
    expect(within(modes).getByText("Ask first")).toBeTruthy();
    expect(within(modes).getByText("Plan")).toBeTruthy();
  });

  it("names the model that runs under Default and offers its efforts, not those of Claude Code's Default row", () => {
    const row = (value: string, displayName: string, resolvedModel: string, efforts: EffortLevel[]) => ({
      value,
      displayName,
      resolvedModel,
      description: "",
      efforts,
    });
    const models = [
      row("default", "Default (recommended)", "claude-opus-5-6", ["high", "max"]),
      row("opus", "Opus", "claude-opus-5-6", ["high", "max"]),
      row("claude-opus-5-5", "Older Opus", "claude-opus-5-5", ["low"]),
    ];
    expect(menuLabel({ ...settings, models }, "claude-opus-5-6", null)).toBe("Opus");
    // The user's Claude Code settings can name another model than the account's default.
    expect(menuLabel({ ...settings, models }, "claude-opus-5-5", null)).toBe("Older Opus");
    menu(true, { models });
    const efforts = within(screen.getByRole("radiogroup", { name: "Effort" }));
    expect(efforts.getByText("low")).toBeTruthy();
    expect(efforts.queryByText("max")).toBeNull();
  });

  it("says when the mode is the user's own default, which the session doesn't report", () => {
    expect(menuLabel({ ...settings, mode: null }, null, null)).toBe("Opus 5.5 · Default mode");
    menu(true, { mode: null });
    const modes = screen.getByRole("radiogroup", { name: "Mode" });
    expect(within(modes).queryByRole("radio", { checked: true })).toBeNull();
    expect(screen.getByText(/Your Claude Code settings choose the mode/)).toBeTruthy();
  });

  it("says what Claude Code runs in place of the model or mode picked", () => {
    const row = (value: string, displayName: string, resolvedModel: string) => ({
      ...{ value, displayName, resolvedModel, description: `For ${value}`, efforts: [] as EffortLevel[] },
    });
    const models = [row("sonnet", "Sonnet 5.6", "claude-sonnet-5-6"), row("haiku", "Haiku 5.5", "claude-haiku-5-5")];
    const haiku = { ...settings, models, model: "haiku" };
    // A dated id, or one with its context size, is the same model.
    const by = (answeredBy: string, over = {}) => menuLabel({ ...haiku, answeredBy, ...over }, null, null);
    expect(by("claude-haiku-5-5-20260301")).toBe("Haiku 5.5");
    expect(menuLabel(haiku, null, null)).toBe("Haiku 5.5");
    expect(by("claude-sonnet-5-6[1m]", { mode: "plan" })).toBe("Haiku 5.5 → Sonnet 5.6 · Plan");
    // One that isn't in the list goes by its id.
    expect(by("claude-opus-5-5")).toBe("Haiku 5.5 → Opus 5.5");
    expect(menuLabel({ ...haiku, mode: "auto", runsIn: "default" }, null, null)).toBe("Haiku 5.5 · Auto → Ask first");
    // The user's own default, once Claude Code has said which mode it is.
    expect(menuLabel({ ...haiku, mode: null, runsIn: "auto" }, null, null)).toBe("Haiku 5.5 · Auto");

    menu(true, { ...haiku, model: "sonnet", answeredBy: "claude-opus-5-5", mode: "auto", runsIn: "default" });
    expect(screen.getByText("Runs as Opus 5.5 now")).toBeTruthy();
    expect(screen.queryByText("For sonnet")).toBeNull();
    expect(screen.getByText("For haiku")).toBeTruthy();
    expect(screen.getByText("Runs as Ask first now.")).toBeTruthy();
  });

  it("won't change a read-only session's mode, and says why", () => {
    expect(menuLabel({ ...settings, mode: "dontAsk", readOnly: true }, null, null)).toBe("Opus 5.5 · Read-only");
    const change = menu(true, { mode: "dontAsk", readOnly: true });
    const mode = screen.getByRole("radiogroup", { name: "Mode" });
    fireEvent.click(within(mode).getByText("Accept edits"));
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByText("Read-only: a teammate's pull request")).toBeTruthy();
  });

  it("offers no way from a read-only session to one with every tool in its folder", () => {
    menu(true, { mode: "dontAsk", readOnly: true });
    for (const name of [/^Hand off/, /^Run as phases/]) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("shows a coordinator no mode, and nothing that needs a tool or a setting it doesn't have", () => {
    const over = { mode: "dontAsk", coordinator: true } as const;
    expect(menuLabel({ ...settings, model: "sonnet", effort: "low", ...over }, null, null)).toBe("Sonnet 5.5 · low");
    const change = menu(true, over);
    expect(screen.queryByRole("radiogroup", { name: "Mode" })).toBeNull();
    for (const name of [/^Hand off/, /^Run as phases/, /^Reset to my settings/, /^Back to CLI/])
      expect(screen.queryByRole("button", { name })).toBeNull();
    // Its own model and effort change as any session's do.
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Effort" })).getByText("high"));
    expect(change).toHaveBeenCalledWith({ type: "set-effort", effort: "high" });
  });

  it("under Default with no Default row, offers the running model's efforts, as vc allows them", () => {
    const models = [
      {
        value: "opus",
        displayName: "Opus 5.5",
        description: "",
        resolvedModel: "claude-opus-5-5",
        efforts: ["high" as const],
      },
      { value: "haiku", displayName: "Haiku 5.5", description: "", resolvedModel: null, efforts: [] },
    ];
    menu(true, { models });
    const efforts = screen.getByRole("radiogroup", { name: "Effort" });
    expect([...efforts.querySelectorAll("label")].map((l) => l.textContent)).toEqual(["Default", "high"]);
  });

  it("folds the models Claude Code keeps out of its short list, and says on their row which one is picked", async () => {
    const row = (value: string, displayName: string, description = "", older?: true) => ({
      ...{ value, displayName, description, resolvedModel: null, efforts: [] },
      ...(older && { older }),
    });
    const models = [
      row("default", "Default (recommended)"),
      row("opus", "Opus 5.6", "For complex work and everyday tasks"),
      row("claude-opus-5", "Opus 5", "", true),
      row("claude-opus-4-8", "Opus 4.8", "", true),
    ];
    const change = menu(true, { models, model: "claude-opus-5" });
    const list = within(screen.getByRole("radiogroup", { name: "Model" }));
    expect(list.getAllByRole("radio")).toHaveLength(2);
    expect(list.getByText("For complex work and everyday tasks")).toBeTruthy();
    expect(list.queryByRole("radio", { checked: true })).toBeNull();
    const older = screen.getByRole("button", { name: /^Older models/ });
    expect(older.textContent).toContain("Opus 5");
    fireEvent.click(older);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: /Opus 4\.8/ }));
    expect(change).toHaveBeenCalledWith({ type: "set-model", model: "claude-opus-4-8" });
    // Picking one leaves the session menu open, as picking any other model does.
    expect(screen.getByRole("dialog", { name: "This session" })).toBeTruthy();
  });

  it("shows no row for older models when Claude Code marks none", () => {
    menu(true);
    expect(screen.queryByRole("button", { name: /^Older models/ })).toBeNull();
  });

  it("says which model Default is: the user's own, or Claude Code's where the session loads none of theirs", async () => {
    menu(true);
    expect(await screen.findByText("Opus 5.6 · high, from your settings")).toBeTruthy();
    cleanup();
    const models = [
      { value: "default", displayName: "Default", description: "", resolvedModel: "claude-opus-5-6", efforts: [] },
      { value: "opus", displayName: "Opus 5.6", description: "", resolvedModel: "claude-opus-5-6", efforts: [] },
    ];
    for (const over of [{ coordinator: true as const }, { readOnly: true }]) {
      menu(true, { models, model: "sonnet", ...over });
      const byDefault = screen.getAllByRole("radio", { name: /^Default/ })[0]?.closest("label");
      expect(byDefault?.textContent).toContain("Opus 5.6");
      expect(screen.queryByText(/from your settings/)).toBeNull();
      cleanup();
    }
  });

  it("still shows an effort the new model doesn't take", () => {
    menu(true, { model: "sonnet", effort: "high" });
    const efforts = screen.getByRole("radiogroup", { name: "Effort" });
    expect(within(efforts).getByRole("radio", { checked: true }).closest("label")?.textContent).toBe(
      "high (not for this model)",
    );
  });

  it("changes the model, effort and mode; Default clears a choice", () => {
    const change = menu(true, { model: "sonnet", effort: "low" });
    const model = screen.getByRole("radiogroup", { name: "Model" });
    fireEvent.click(within(model).getByRole("radio", { name: /^Default/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Plan" }));
    expect(change.mock.calls).toEqual([[{ type: "set-model", model: null }], [{ type: "set-mode", mode: "plan" }]]);
  });

  it("offers the efforts the picked model takes", () => {
    menu(true, { model: "sonnet" });
    const efforts = screen.getByRole("radiogroup", { name: "Effort" });
    expect([...efforts.querySelectorAll("label")].map((l) => l.textContent)).toEqual(["Default", "low"]);
  });

  it("resets and compacts from its buttons, only while the session runs", () => {
    const onReset = vi.fn();
    const onCompact = vi.fn();
    const props = {
      mac: true,
      settings,
      current: null,
      context: null,
      change: vi.fn(),
      askDefault,
      onReset,
      onCompact,
      onRename: vi.fn(),
      done: false,
      onMarkDone: vi.fn(),
      onArchive: vi.fn(),
      onBackToCli: vi.fn(),
      onHandOff: vi.fn(),
      onRunPlan: vi.fn(),
      starting: false,
    };
    const { rerender } = render(<SessionMenu {...props} live />);
    fireEvent.click(screen.getByRole("button", { name: /Model, effort and mode/ }));
    fireEvent.click(screen.getByRole("button", { name: "Reset to my settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Compact context" }));
    rerender(<SessionMenu {...props} live={false} />);
    expect(screen.getByRole("button", { name: "Compact context" })).toHaveProperty("disabled", true);
    expect([onReset.mock.calls.length, onCompact.mock.calls.length]).toEqual([1, 1]);
  });

  it("hands off, runs a plan, renames and archives from its buttons, with their keys, closing first, also while stopped", async () => {
    const onRename = vi.fn();
    const onArchive = vi.fn();
    const onHandOff = vi.fn();
    const onRunPlan = vi.fn();
    const props = {
      settings,
      current: null,
      context: null,
      change: vi.fn(),
      askDefault,
      onReset: vi.fn(),
      onCompact: vi.fn(),
      onRename,
      done: false,
      onMarkDone: vi.fn(),
      onArchive,
      onBackToCli: vi.fn(),
      onHandOff,
      onRunPlan,
      starting: false,
    };
    render(<SessionMenu {...props} mac={false} live={false} />);
    const trigger = screen.getByRole("button", { name: /Model, effort and mode/ });
    fireEvent.click(trigger);
    const rename = screen.getByRole("button", { name: /^Rename/ });
    expect(rename.textContent).toBe("RenameCtrlR");
    fireEvent.click(rename);
    // ui-sdk unmounts a popover its open prop closes a microtask later, once focus has gone back to the trigger.
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Rename/ })).toBeNull());
    fireEvent.click(trigger);
    const archive = screen.getByRole("button", { name: /^Archive/ });
    expect(archive.textContent).toBe("ArchiveCtrl⌫");
    fireEvent.click(archive);
    fireEvent.click(trigger);
    const handOff = screen.getByRole("button", { name: /^Hand off/ });
    expect(handOff.textContent).toBe("Hand off…Ctrl⇧H");
    fireEvent.click(handOff);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Hand off/ })).toBeNull());
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Run as phases…" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Run as phases…" })).toBeNull());
    expect([onRename, onArchive, onHandOff, onRunPlan].map((f) => f.mock.calls.length)).toEqual([1, 1, 1, 1]);
  });

  it("has Hand off off while the session starts, as ⇧⌘H is", () => {
    const onHandOff = vi.fn();
    const props = {
      mac: true,
      settings,
      current: null,
      context: null,
      live: true,
      change: vi.fn(),
      askDefault,
      onReset: vi.fn(),
      onCompact: vi.fn(),
      onRename: vi.fn(),
      done: false,
      onMarkDone: vi.fn(),
      onArchive: vi.fn(),
      onBackToCli: vi.fn(),
      onHandOff,
      onRunPlan: vi.fn(),
    };
    const { rerender } = render(<SessionMenu {...props} starting />);
    fireEvent.click(screen.getByRole("button", { name: /Model, effort and mode/ }));
    const handOff = screen.getByRole("button", { name: /^Hand off/ });
    expect(handOff).toHaveProperty("disabled", true);
    fireEvent.click(handOff);
    expect(onHandOff).not.toHaveBeenCalled();
    rerender(<SessionMenu {...props} starting={false} />);
    fireEvent.click(screen.getByRole("button", { name: /^Hand off/ }));
    expect(onHandOff).toHaveBeenCalledOnce();
  });

  it("goes back to the CLI with the key the session's view binds, closing first, only while the session runs", async () => {
    const onBackToCli = vi.fn();
    const props = {
      mac: true,
      settings,
      current: null,
      context: null,
      change: vi.fn(),
      askDefault,
      onReset: vi.fn(),
      onCompact: vi.fn(),
      onRename: vi.fn(),
      done: false,
      onMarkDone: vi.fn(),
      onArchive: vi.fn(),
      onBackToCli,
      onHandOff: vi.fn(),
      onRunPlan: vi.fn(),
      starting: false,
    };
    const { rerender } = render(<SessionMenu {...props} live />);
    const trigger = screen.getByRole("button", { name: /Model, effort and mode/ });
    fireEvent.click(trigger);
    const back = screen.getByRole("button", { name: /^Back to CLI/ });
    expect(back.textContent).toBe("Back to CLI⇧⌘E");
    expect(back.lastElementChild?.textContent).toBe("⇧⌘E");
    fireEvent.click(back);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Back to CLI/ })).toBeNull());
    expect(onBackToCli).toHaveBeenCalledTimes(1);
    fireEvent.click(trigger);
    rerender(<SessionMenu {...props} live={false} />);
    expect(screen.getByRole("button", { name: /^Back to CLI/ })).toHaveProperty("disabled", true);
  });

  it("marks the session done, or not done once it is, with its key, closing first", async () => {
    const onMarkDone = vi.fn();
    const props = {
      mac: true,
      settings,
      current: null,
      context: null,
      live: true,
      change: vi.fn(),
      askDefault,
      onReset: vi.fn(),
      onCompact: vi.fn(),
      onRename: vi.fn(),
      onMarkDone,
      onArchive: vi.fn(),
      onBackToCli: vi.fn(),
      onHandOff: vi.fn(),
      onRunPlan: vi.fn(),
      starting: false,
    };
    const { rerender } = render(<SessionMenu {...props} done={false} />);
    const trigger = screen.getByRole("button", { name: /Model, effort and mode/ });
    fireEvent.click(trigger);
    const mark = screen.getByRole("button", { name: /^Mark done/ });
    expect(mark.textContent).toBe("Mark done⌘D");
    // Its other buttons show their keys as they are now too.
    const menu = ["Hand off…", "Rename", "Mark done", "Back to CLI", "Archive"];
    const ids = ["handoff", "rename", "done", "terminal", "archive"].map((id) => `session.${id}` as const);
    bindKeys(Object.fromEntries(ids.map((id, n) => [id, `F${n + 5}`])));
    expect(menu.map((name) => screen.getByRole("button", { name: new RegExp(`^${name}`) }).textContent)).toEqual(
      menu.map((name, n) => `${name}F${n + 5}`),
    );
    fireEvent.click(mark);
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Mark done/ })).toBeNull());
    rerender(<SessionMenu {...props} done />);
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: /^Mark not done/ }));
    expect(onMarkDone).toHaveBeenCalledTimes(2);
  });

  it("can't change a session that isn't running, and says so", () => {
    const change = menu(false);
    fireEvent.click(screen.getByRole("radio", { name: "Plan" }));
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByText(/isn't running/)).toBeTruthy();
  });

  it("resets to Claude Code's own model, effort and default mode, and keeps a mode MoonVane doesn't set", () => {
    const clear = [
      { type: "set-model", model: null },
      { type: "set-effort", effort: null },
    ];
    expect(resetTo("plan", false)).toEqual({
      msgs: [...clear, { type: "set-mode", mode: "plan", own: true }],
      kept: null,
    });
    expect(resetTo(null, false)).toEqual({
      msgs: [...clear, { type: "set-mode", mode: "default", own: true }],
      kept: null,
    });
    expect(resetTo("bypassPermissions", false)).toEqual({ msgs: clear, kept: "bypassPermissions" });
    expect(resetTo("plan", true)).toEqual({ msgs: clear, kept: null });
  });
});

describe("the Rename sheet", () => {
  it("starts from the session's name and closes once main has the new one", async () => {
    const rename = vi.fn(async () => undefined);
    const onClose = vi.fn();
    render(<RenameSheet name="shop" unnamed="Fix sheet height" rename={rename} onClose={onClose} />);
    const box = screen.getByRole("textbox", { name: "Name" });
    expect(box).toHaveProperty("value", "shop");
    fireEvent.change(box, { target: { value: "Fix the login" } });
    fireEvent.submit(box);
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(rename).toHaveBeenCalledWith("Fix the login");
  });

  it("starts empty for a session not renamed yet, offering the name it has without one", () => {
    render(<RenameSheet name="" unnamed="Fix sheet height" rename={vi.fn()} onClose={vi.fn()} />);
    const box = screen.getByRole("textbox", { name: "Name" });
    expect([box.getAttribute("value"), box.getAttribute("placeholder")]).toEqual(["", "Fix sheet height"]);
    expect(screen.getByText("Leave it empty to call it Fix sheet height again.")).toBeTruthy();
  });

  it("stays open and says why when main can't rename it", async () => {
    const onClose = vi.fn();
    const rename = async () => {
      throw new Error("No session 3");
    };
    render(<RenameSheet name="shop" unnamed="shop" rename={rename} onClose={onClose} />);
    fireEvent.submit(screen.getByRole("textbox", { name: "Name" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't rename the session: No session 3");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("names a session after its folder until it is renamed", () => {
    expect(nameOf({ cwd: "/home/me/Projects/shop" })).toBe("shop");
    expect(nameOf({ cwd: "/home/me/Projects/shop", title: "Fix the login" })).toBe("Fix the login");
  });
});

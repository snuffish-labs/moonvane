// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionSettings } from "visual-companion/session-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { menuLabel, resetTo, SessionMenu } from "../src/renderer/session-menu/SessionMenu.js";

afterEach(cleanup);

const settings: SessionSettings = {
  model: null,
  effort: null,
  mode: "default",
  models: [
    { value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null, efforts: ["low", "high"] },
    { value: "sonnet", displayName: "Sonnet 5.5", description: "", resolvedModel: null, efforts: ["low"] },
  ],
};

function menu(live = true, over: Partial<SessionSettings> = {}) {
  const change = vi.fn();
  render(
    <SessionMenu
      settings={{ ...settings, ...over }}
      current="claude-opus-5-5"
      live={live}
      change={change}
      onReset={vi.fn()}
      onCompact={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /Model, effort and mode/ }));
  return change;
}

describe("the session menu", () => {
  it("names the model, effort and mode in effect", () => {
    expect(menuLabel(settings, null)).toBe("Opus 5.5 · Ask");
    expect(menuLabel({ ...settings, model: "sonnet", effort: "low", mode: "plan" }, null)).toBe(
      "Sonnet 5.5 · low · Plan",
    );
  });

  it("says when the mode is the user's own default, which the session doesn't report", () => {
    expect(menuLabel({ ...settings, mode: null }, null)).toBe("Opus 5.5 · Your default mode");
    menu(true, { mode: null });
    const modes = screen.getByRole("radiogroup", { name: "Mode" });
    expect(within(modes).queryByRole("radio", { checked: true })).toBeNull();
    expect(screen.getByText(/Your Claude Code settings choose the mode/)).toBeTruthy();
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
    fireEvent.click(within(model).getByRole("radio", { name: "Default" }));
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
    const props = { settings, current: null, change: vi.fn(), onReset, onCompact };
    const { rerender } = render(<SessionMenu {...props} live />);
    fireEvent.click(screen.getByRole("button", { name: /Model, effort and mode/ }));
    fireEvent.click(screen.getByRole("button", { name: "Reset to my settings" }));
    fireEvent.click(screen.getByRole("button", { name: "Compact context" }));
    rerender(<SessionMenu {...props} live={false} />);
    expect(screen.getByRole("button", { name: "Compact context" })).toHaveProperty("disabled", true);
    expect([onReset.mock.calls.length, onCompact.mock.calls.length]).toEqual([1, 1]);
  });

  it("can't change a session that isn't running, and says so", () => {
    const change = menu(false);
    fireEvent.click(screen.getByRole("radio", { name: "Plan" }));
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByText(/isn't running/)).toBeTruthy();
  });

  it("resets to Claude Code's own model, effort and default mode, and keeps a mode Klådler doesn't set", () => {
    const clear = [
      { type: "set-model", model: null },
      { type: "set-effort", effort: null },
    ];
    expect(resetTo("plan")).toEqual({ msgs: [...clear, { type: "set-mode", mode: "plan" }], kept: null });
    expect(resetTo(null)).toEqual({ msgs: [...clear, { type: "set-mode", mode: "default" }], kept: null });
    expect(resetTo("bypassPermissions")).toEqual({ msgs: clear, kept: "bypassPermissions" });
  });
});

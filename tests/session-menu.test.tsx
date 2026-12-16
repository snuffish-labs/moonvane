// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { SessionSettings } from "visual-companion/session-view";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { menuLabel, SessionMenu } from "../src/renderer/session-menu/SessionMenu.js";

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
  render(<SessionMenu settings={{ ...settings, ...over }} live={live} change={change} />);
  fireEvent.click(screen.getByRole("button", { name: /Model, effort and mode/ }));
  return change;
}

describe("the session menu", () => {
  it("names the model, effort and mode in effect", () => {
    expect(menuLabel(settings)).toBe("Opus 5.5 · Ask");
    expect(menuLabel({ ...settings, model: "sonnet", effort: "low", mode: "plan" })).toBe("Sonnet 5.5 · low · Plan");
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

  it("can't change a session that isn't running, and says so", () => {
    const change = menu(false);
    fireEvent.click(screen.getByRole("radio", { name: "Plan" }));
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByText(/isn't running/)).toBeTruthy();
  });
});

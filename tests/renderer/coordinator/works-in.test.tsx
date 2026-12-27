// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CoordinatorTab } from "../../../src/renderer/coordinator/place.js";
import { WorksIn } from "../../../src/renderer/coordinator/WorksIn.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(tab: CoordinatorTab = "Conversation", starting = false) {
  const addFolder = vi.fn(async () => undefined);
  vi.stubGlobal("moonvane", {
    worksIn: vi.fn(async () => [{ folder: "/work/shop-web", branch: "main", remote: "origin" }]),
    addFolder,
  });
  const onTab = vi.fn();
  render(
    <WorksIn
      id="c1"
      folders={[{ folder: "/work/shop-web", worktrees: 0 }]}
      starting={starting}
      tab={tab}
      onTab={onTab}
    />,
  );
  return { onTab, addFolder };
}

describe("WorksIn underline tabs (D1: 2)", () => {
  it("renders flat underline tabs with trailing ⇥ chip, arrow keys, roving tabIndex, and Tab stepping", () => {
    const { onTab } = show("Conversation");
    const list = screen.getByRole("tablist", { name: "Coordinator" });
    expect(list.getAttribute("data-variant")).toBe("underline");
    expect(list.textContent).toContain("⇥");

    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.getAttribute("tabindex"))).toEqual(["0", "-1", "-1", "-1"]);

    tabs[0]?.focus();
    fireEvent.keyDown(tabs[0] as HTMLElement, { key: "ArrowRight" });
    expect(onTab).toHaveBeenLastCalledWith("Landing");
    expect(document.activeElement).toBe(tabs[1]);

    fireEvent.keyDown(tabs[1] as HTMLElement, { key: "End" });
    expect(onTab).toHaveBeenLastCalledWith("Rules");
    expect(document.activeElement).toBe(tabs[3]);

    fireEvent.keyDown(tabs[3] as HTMLElement, { key: "Home" });
    expect(onTab).toHaveBeenLastCalledWith("Conversation");

    fireEvent.keyDown(document.body, { key: "Tab" });
    expect(onTab).toHaveBeenLastCalledWith("Landing");
    fireEvent.keyDown(document.body, { key: "Tab", shiftKey: true });
    expect(onTab).toHaveBeenLastCalledWith("Rules");
  });

  it.each(NEW_KEYS)("adds a folder on its changed key alone, %s, which the button shows", async (key) => {
    bindKeys({ "coordinator.addFolder": key });
    const { addFolder } = show();
    expect(screen.getByRole("button", { name: /^Add a folder/ }).textContent).toContain(keyText(key, false));
    pressKey("Shift+A", document.body, { mac: false });
    expect(addFolder).not.toHaveBeenCalled();
    await act(async () => pressKey(key, document.body, { mac: false }));
    expect(addFolder).toHaveBeenCalledExactlyOnceWith("c1");
  });

  it("ignores Tab stepping while typing or when a dialog is open", () => {
    const { onTab } = show("Conversation");
    const input = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(input, { key: "Tab" });
    input.remove();

    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    fireEvent.keyDown(document.body, { key: "Tab" });
    dialog.remove();

    expect(onTab).not.toHaveBeenCalled();
  });
});

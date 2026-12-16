// @vitest-environment jsdom
import "./setup-ui-sdk.js";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SettingsView } from "../src/renderer/settings/SettingsView.js";

afterEach(cleanup);

function view(onChange = vi.fn(async () => undefined)) {
  render(<SettingsView settings={{ theme: "system" }} onChange={onChange} mac />);
  return onChange;
}

describe("the Settings window", () => {
  it("shows the theme in Appearance and saves a pick as it is made", async () => {
    const onChange = view();
    expect(screen.getByRole("heading", { level: 1, name: "Appearance" })).toBeTruthy();
    expect((screen.getByRole("radio", { name: "System" }) as HTMLInputElement).getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.click(screen.getByText("Latte"));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("theme", "latte"));
  });

  it("shows why a change was refused", async () => {
    view(vi.fn(async () => Promise.reject(new Error("disk full"))));
    fireEvent.click(screen.getByText("Mocha"));
    expect((await screen.findByRole("alert")).textContent).toBe("disk full");
  });

  it("searches every row, and says when nothing matches", () => {
    view();
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    fireEvent.change(search, { target: { value: "dark" } });
    expect(screen.getByText("Theme", { selector: ".kd-settings-label" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "telemetry" } });
    expect(screen.getByText("No setting matches “telemetry”.")).toBeTruthy();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("focuses the search on ⌘F, as its key chip says", () => {
    view();
    fireEvent.keyDown(window, { key: "f", metaKey: true });
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
    expect(screen.getByText("⌘F")).toBeTruthy();
  });
});

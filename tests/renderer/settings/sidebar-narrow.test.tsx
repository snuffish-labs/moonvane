// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useSidebar } from "../../../src/renderer/window/sidebar.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("useSidebar when covered in a narrow window", () => {
  it("clamps covered width to 200px under 960px wide", () => {
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(940);
    const { result } = renderHook(() => useSidebar(vi.fn(), "Settings"));
    expect(result.current.width).toBe(200);
    expect(result.current.rail).toBe(false);
    expect(result.current.divider).toBeNull();
  });

  it("keeps the saved full width at 960px and above", () => {
    localStorage.setItem("moonvane.size.sidebar", "280");
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(1120);
    const { result } = renderHook(() => useSidebar(vi.fn(), "Settings"));
    expect(result.current.width).toBe(280);
  });
});

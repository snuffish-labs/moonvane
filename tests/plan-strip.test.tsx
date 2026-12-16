// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlanStrip } from "../src/renderer/chat/PlanStrip.js";

afterEach(cleanup);

describe("PlanStrip", () => {
  it("shows the session's context in thousands and percent, with a tick where it compacts", () => {
    render(<PlanStrip context={{ tokens: 612_400, max: 1_000_000, percent: 61.2, autoCompact: 800_000 }} />);
    expect(screen.getByRole("region", { name: "Plan" }).textContent).toBe("Context612k · 61%");
    const meter = screen.getByRole("meter", { name: "Context used" });
    expect(meter.getAttribute("aria-valuenow")).toBe("61");
    expect(meter.getAttribute("aria-valuetext")).toBe("612k tokens, 61%; Claude Code compacts at 80%");
    expect(meter.getAttribute("title")).toBe("Claude Code compacts at 80%");
    expect(meter.querySelector<HTMLElement>(".kd-context-tick")?.style.left).toBe("80%");
  });

  it("has no tick when Claude Code won't compact on its own", () => {
    render(<PlanStrip context={{ tokens: 41_000, max: 200_000, percent: 20.5, autoCompact: null }} />);
    expect(screen.getByRole("region", { name: "Plan" }).textContent).toBe("Context41k · 21%");
    const meter = screen.getByRole("meter", { name: "Context used" });
    expect(meter.getAttribute("aria-valuetext")).toBe("41k tokens, 21%");
    expect(meter.querySelector(".kd-context-tick")).toBeNull();
  });

  it("shows no meter before the session has read its context", () => {
    render(<PlanStrip context={null} />);
    expect(screen.getByRole("region", { name: "Plan" })).toBeTruthy();
    expect(screen.queryByRole("meter")).toBeNull();
  });
});

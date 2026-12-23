// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PhaseEnding } from "../../../src/main/plans/saved-plans.js";
import { NewPlanSheet } from "../../../src/renderer/new-plan/NewPlanSheet.js";

afterEach(cleanup);

const FILE = "/work/shop-web/docs/plans/checkout-rewrite.md";

type Props = Parameters<typeof NewPlanSheet>[0];
async function sheet(over: Partial<Props> = {}) {
  const props = {
    ...{ mac: true, folder: "shop-web", picks: { model: null, mode: null }, defaultModel: "Opus 5.5 · high" },
    ending: vi.fn(async (): Promise<PhaseEnding> => ({ phaseEnd: "auto", git: true })),
    save: vi.fn<Props["save"]>(async () => FILE),
    onSaved: vi.fn(),
    start: vi.fn<Props["start"]>(async () => undefined),
    onClose: vi.fn(),
    ...over,
  };
  render(<NewPlanSheet {...props} />);
  await act(async () => undefined);
  return props;
}
const line = (name: string) => screen.getByRole<HTMLTextAreaElement>("textbox", { name });
const type = (name: string, value: string) => fireEvent.change(line(name), { target: { value } });
const button = (name: RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
/** A key where the focus is, as the user presses it. */
const press = (key: string, more: object = {}) =>
  act(async () => void fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more }));
const focused = () => document.activeElement?.getAttribute("aria-label");
const lines = () => screen.getAllByRole<HTMLTextAreaElement>("textbox").map((t) => t.value);

describe("NewPlanSheet", () => {
  it("writes a plan by keyboard and starts phase 1 of it once, with the picks", async () => {
    const props = await sheet({ picks: { model: "sonnet", mode: null } });
    expect(button(/^Start phase 1/).disabled).toBe(true);
    act(() => line("Plan name").focus());
    type("Plan name", "Checkout rewrite");
    await press("Enter");
    expect(focused()).toBe("Phase 1");
    type("Phase 1", "Map the cart");
    await press("Enter");
    type("Phase 1, step 1", "List");
    await press("Enter");
    expect(focused()).toBe("Phase 1, step 2");
    await press("Enter", { altKey: true });
    expect(focused()).toBe("Phase 2");
    type("Phase 2", "Pay");
    await press("ArrowUp", { altKey: true });
    expect(focused()).toBe("Phase 1");
    expect(lines()).toEqual(["Checkout rewrite", "Pay", "", "Map the cart", "List"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Mode" }), { target: { value: "plan" } });
    fireEvent.keyDown(line("Phase 1"), { key: "Enter", metaKey: true });
    fireEvent.keyDown(line("Phase 1"), { key: "Enter", metaKey: true });
    await act(async () => undefined);
    const phases = [
      { name: "Pay", steps: [] },
      { name: "Map the cart", steps: ["List"] },
    ];
    expect(vi.mocked(props.save).mock.calls).toEqual([[{ name: "Checkout rewrite", goal: null, phases }, null]]);
    expect(vi.mocked(props.start).mock.calls).toEqual([[FILE, { model: "sonnet", mode: "plan" }]]);
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("takes an empty step out with ⌫, but not while the key is held down", async () => {
    await sheet();
    type("Phase 1, step 1", "List");
    type("Phase 1, step 2", "Write");
    type("Phase 1, step 2", "");
    act(() => line("Phase 1, step 2").focus());
    await press("Backspace", { repeat: true });
    expect(focused()).toBe("Phase 1, step 2");
    await press("Backspace");
    expect(focused()).toBe("Phase 1, step 1");
  });

  it("keeps the focus in the sheet while a press on Start phase 1 starts it", async () => {
    await sheet({ start: () => new Promise(() => undefined) });
    type("Plan name", "Checkout rewrite");
    type("Phase 1", "Map the cart");
    button(/^Start phase 1/).focus();
    await act(async () => button(/^Start phase 1/).click());
    expect(document.activeElement?.className).toBe("kd-handoff-main");
  });

  it("saves only with ⌘S, says where, and starts nothing", async () => {
    const props = await sheet();
    type("Plan name", "Checkout rewrite");
    expect(screen.getByText("docs/plans/checkout-rewrite.md · git-ignored")).toBeTruthy();
    fireEvent.keyDown(line("Plan name"), { key: "s", metaKey: true });
    expect(props.save).not.toHaveBeenCalled();
    type("Phase 1", "Map the cart");
    await act(async () => void fireEvent.keyDown(line("Phase 1"), { key: "s", metaKey: true }));
    expect(props.onSaved).toHaveBeenCalledWith("Saved the plan to docs/plans/checkout-rewrite.md");
    expect(props.start).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("stays open when phase 1 doesn't start, and saves over the same file the next time", async () => {
    const props = await sheet({ start: vi.fn(async () => Promise.reject(new Error("vc exited"))) });
    type("Plan name", "Checkout rewrite");
    type("Phase 1", "Map the cart");
    await act(async () => button(/^Start phase 1/).click());
    expect(screen.getByRole("alert").textContent).toBe("The plan is saved, but phase 1 didn't start: vc exited");
    await act(async () => button(/^Start phase 1/).click());
    expect(vi.mocked(props.save).mock.calls.map(([, file]) => file)).toEqual([null, FILE]);
    // Nothing written since it was saved, so nothing to ask about.
    fireEvent.click(button(/^Cancel/));
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it("closes a blank plan at once, and asks before it discards what is written", async () => {
    const props = await sheet();
    fireEvent.click(button(/^Cancel/));
    expect(props.onClose).toHaveBeenCalledOnce();
    type("Phase 1", "Map the cart");
    await press("Escape");
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(document.activeElement?.textContent).toBe("Keep writingEsc");
    await press("Escape");
    expect(focused()).toBe("Phase 1");
    expect(line("Phase 1").value).toBe("Map the cart");
    fireEvent.click(button(/^Cancel/));
    fireEvent.click(button(/^Discard/));
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(props.save).not.toHaveBeenCalled();
  });

  it.each([
    ["auto", true, /next phase starts on its own/],
    ["ask", true, /handoff sheet opens/],
    ["off", true, /shows a Phase done card/],
    ["auto", false, /shop-web isn't in a git repository/],
  ] as const)("says what follows a phase with %s, in git: %s", async (phaseEnd, git, says) => {
    await sheet({ ending: async () => ({ phaseEnd, git }) });
    expect(screen.getByText(says)).toBeTruthy();
    expect(screen.queryByText(/git-ignored/) !== null).toBe(git);
  });

  it("reads what follows a phase again when the window has the focus back", async () => {
    let phaseEnd: PhaseEnding["phaseEnd"] = "auto";
    await sheet({ ending: async () => ({ phaseEnd, git: true }) });
    phaseEnd = "off";
    await act(async () => void window.dispatchEvent(new Event("focus")));
    expect(screen.getByText(/shows a Phase done card/)).toBeTruthy();
  });
});

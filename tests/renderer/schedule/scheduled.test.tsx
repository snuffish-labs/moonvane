// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { Scheduled } from "../../../src/renderer/schedule/Scheduled.js";
import type { Schedule, Schedules } from "../../../src/shared/schedule.js";

afterEach(cleanup);

const NOW = new Date(2026, 11, 29, 15).getTime();
const daily: Schedule = {
  ...{ id: "s1", message: "Read new crash reports\nand say what is new", folder: "/work/shop-web", folders: [] },
  ...{ mode: "default", model: null, worktree: false, when: { days: [0, 1, 2, 3, 4, 5, 6], time: "07:30" } },
  next: new Date(2026, 11, 30, 7, 30).getTime(),
};

function show(schedule: Partial<Schedule> = {}, more: Omit<Schedules, "list"> = {}) {
  const props = { onRun: vi.fn(), onRemove: vi.fn() };
  render(<Scheduled schedules={{ list: [{ ...daily, ...schedule }], ...more }} now={NOW} {...props} />);
  return { ...props, row: screen.getByRole("button", { name: /^Read new crash reports/ }) };
}

describe("the sidebar's Scheduled list", () => {
  it("says a session's first line, when it is next and how often", () => {
    const { row } = show();
    expect(row.textContent).toMatch(/Read new crash reportsTomorrow 07:30 · every day\/work\/shop-web$/);
    expect(row.title).toBe(daily.message);
  });

  it("starts one now and removes it, from the menu that a click opens", async () => {
    const { row, onRun, onRemove } = show();
    fireEvent.click(row);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Run now" }));
    expect(onRun).toHaveBeenCalledExactlyOnceWith("s1");
    fireEvent.contextMenu(row);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(onRemove).toHaveBeenCalledExactlyOnceWith("s1");
  });

  it("can't start one whose last run isn't over, and says why in the menu", async () => {
    const { row, onRun } = show({}, { goes: { s1: "waits" } });
    fireEvent.click(row);
    const item = await screen.findByRole("menuitem", { name: /^Run now/ });
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain("Its last run still waits for you");
    fireEvent.click(item);
    expect(onRun).not.toHaveBeenCalled();
    cleanup();
    fireEvent.click(show({}, { goes: { s1: "works", other: "waits" } }).row);
    expect((await screen.findByRole("menuitem", { name: /^Run now/ })).textContent).toContain("still works");
  });

  it("says that one waits for the usage limit, and when that opens", () => {
    const limitOpens = new Date(2026, 11, 29, 16, 10).getTime();
    const { row } = show({ next: NOW - 60_000 }, { limitOpens });
    expect(row.textContent).toMatch(/Waits for the usage limit, opens 16:10 · every day/);
    expect(row.querySelector(".kd-ring")?.getAttribute("data-state")).toBe("waiting");
    cleanup();
    const thursday = show({ next: NOW - 60_000 }, { limitOpens: new Date(2026, 11, 31, 14, 10).getTime() }).row;
    expect(thursday.textContent).toMatch(/opens Thursday 14:10/);
    cleanup();
    // One that isn't due says when it is next.
    expect(show({}, { limitOpens }).row.textContent).toContain("Tomorrow");
  });

  it("says that a time was skipped, and why", () => {
    const at = new Date(2026, 11, 29, 7, 30).getTime();
    expect(show({ skipped: { at, waited: true } }).row.textContent).toMatch(
      /Tomorrow .*Skipped today 07:30: the run before it still waited for you/,
    );
    cleanup();
    const { row } = show({ next: null, when: { at }, skipped: { at, waited: false } });
    expect(row.textContent).toMatch(/Won't run again · onceSkipped .*: the run before it still worked/);
  });

  it("says how many earlier runs are in History", () => {
    expect(show({ earlier: 6 }).row.textContent).toContain("6 earlier runs in History");
    cleanup();
    expect(show({ earlier: 1 }).row.textContent).toContain("1 earlier run in History");
  });

  it("says why one couldn't start, and that one for a single time won't again", () => {
    const { row } = show({ next: null, when: { at: NOW - 60_000 }, error: "The folder is gone" });
    expect(row.textContent).toContain("Won't run again · once");
    expect(row.textContent).toContain("Didn't start: The folder is gone");
  });

  it("says that they go with MoonVane where they can't be kept", () => {
    show({}, { untilQuit: true });
    expect(screen.getByText(/^These go when MoonVane quits/)).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { Scheduled } from "../../../src/renderer/schedule/Scheduled.js";
import type { Schedule } from "../../../src/shared/schedule.js";

afterEach(cleanup);

const NOW = new Date(2026, 11, 29, 15).getTime();
const daily: Schedule = {
  ...{ id: "s1", message: "Read new crash reports\nand say what is new", folder: "/work/shop-web", folders: [] },
  ...{ mode: "default", model: null, worktree: false, when: { days: [0, 1, 2, 3, 4, 5, 6], time: "07:30" } },
  next: new Date(2026, 11, 30, 7, 30).getTime(),
};

function show(schedule: Partial<Schedule> = {}, more: { untilQuit?: true } = {}) {
  const props = { onRun: vi.fn(), onRemove: vi.fn() };
  render(<Scheduled schedules={{ list: [{ ...daily, ...schedule }], ...more }} now={NOW} {...props} />);
  return { ...props, row: screen.getByRole("button", { name: /^Read new crash reports/ }) };
}

describe("the sidebar's Scheduled list", () => {
  it("says a session's first line, when it is next and how often", () => {
    const { row } = show();
    expect(row.textContent).toMatch(/Read new crash reportsTomorrow 0?7[:.]30.* · every day$/);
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

  it("says that one is held up by its last run", () => {
    expect(show({ next: NOW - 60_000 }).row.textContent).toContain("Waits for its last run · every day");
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

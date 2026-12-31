// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NewerBuildEntry, whenBuilt } from "../../../src/renderer/updates/NewerBuildEntry.js";

afterEach(cleanup);

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const NOW = at(29, 15);
const build = {
  tag: "v0.1.4",
  builtAt: at(29, 11, 20),
  yoursAt: at(27, 9),
  changes: 12,
  newest: ["Show the running app", "Move a workspace", "Say what fills the context"],
  url: "https://github.com/snuffish-labs/moonvane/releases/tag/v0.1.4",
};

describe("when the builds are from", () => {
  it.each([
    [at(29, 11, 20), at(27, 9), /^Built today at 11[:.]20.*\. Yours is from Sunday\.$/],
    [at(29, 11, 20), at(29, 9, 5), /^Built today at 11[:.]20.*\. Yours is from today at 0?9[:.]05.*\.$/],
    [at(28, 23, 50), at(10, 9), /^Built yesterday at .*\. Yours is from 10 December\.$/],
    [at(26, 8), at(25, 9), /^Built on Saturday at .*\. Yours is from Friday\.$/],
  ])("reads as you'd say it", (builtAt, yoursAt, words) => {
    expect(whenBuilt({ ...build, builtAt, yoursAt }, NOW)).toMatch(words);
  });
});

describe("the entry for a newer build", () => {
  it("says what is new and where to get it, and Not this one turns it down", async () => {
    const onNotThis = vi.fn();
    render(<NewerBuildEntry build={build} now={NOW} onNotThis={onNotThis} />);
    fireEvent.click(screen.getByRole("button", { name: /Newer build\s*12 changes/ }));
    await screen.findByText("Move a workspace");
    expect(screen.getByText("and 9 more changes")).toBeTruthy();
    expect(screen.getByText(/^Get it/).getAttribute("href")).toBe(build.url);
    fireEvent.click(screen.getByText("Not this one"));
    expect(onNotThis).toHaveBeenCalledOnce();
  });

  it("counts one change as one, and has no more to count", async () => {
    render(<NewerBuildEntry build={{ ...build, changes: 1, newest: ["One"] }} now={NOW} onNotThis={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Newer build\s*1 change$/ }));
    await screen.findByText("One");
    expect(screen.queryByText(/more change/)).toBeNull();
  });
});

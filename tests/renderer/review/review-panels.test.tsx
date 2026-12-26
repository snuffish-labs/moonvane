// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIST, OVERVIEW, REVIEWERS, ReviewBody, WithSidePanel } from "../../../src/renderer/review/panels.js";
import "../../helpers/setup-ui-sdk.js";

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const roomOf = (width: number) => vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(width);
const divider = (what: string) => screen.getByRole("separator", { name: new RegExp(`^Resize ${what}`) });
const press = (what: string, key: string, times: number) => {
  for (let i = 0; i < times; i++) fireEvent.keyDown(divider(what), { key });
};

function body(over: Partial<Parameters<typeof ReviewBody>[0]> = {}) {
  cleanup();
  const { container } = render(
    <ReviewBody files={<nav />} filesShown rail={<aside />} railShown {...over}>
      <main />
    </ReviewBody>,
  );
  const style = (container.firstElementChild as HTMLElement).style;
  return () => ["--files-width", "--rail-width"].map((name) => Number.parseInt(style.getPropertyValue(name), 10));
}

describe("the panels beside the diffs", () => {
  it("start at their tokens' widths", () => {
    const [files, rail] = body()();
    const tokens = readFileSync("src/ui/tokens.css", "utf8");
    expect(tokens).toContain(`--review-files: ${files}px;`);
    expect(tokens).toContain(`--inspector: ${rail}px;`);
  });

  it("size from 220 to 480px, are kept for every review, and go back on a double-click", () => {
    roomOf(3000);
    let widths = body();
    press("file list", "ArrowRight", 20);
    press("context", "ArrowLeft", 20);
    expect(widths()).toEqual([480, 480]);
    widths = body();
    expect(widths()).toEqual([480, 480]);
    press("file list", "ArrowLeft", 20);
    press("context", "ArrowRight", 20);
    expect(widths()).toEqual([220, 220]);
    fireEvent.doubleClick(divider("file list"));
    fireEvent.doubleClick(divider("context"));
    expect(widths()).toEqual([300, 256]);
  });

  it("leave the diffs 600px: the rail stops there, and makes way for the list", () => {
    roomOf(1200);
    const widths = body();
    press("context", "ArrowLeft", 20);
    expect(widths()).toEqual([300, 300]);
    press("file list", "ArrowRight", 2);
    expect(widths()).toEqual([332, 268]);
    press("file list", "ArrowRight", 20);
    expect(widths()).toEqual([380, 220]);
    press("file list", "ArrowLeft", 20);
    press("context", "ArrowLeft", 20);
    expect(widths()).toEqual([220, 380]);
  });

  it("give way in a smaller room, the rail first, and take their widths back in a larger one", () => {
    roomOf(3000);
    body();
    press("file list", "ArrowRight", 5);
    press("context", "ArrowLeft", 9);
    roomOf(1240);
    expect(body()()).toEqual([380, 260]);
    roomOf(1100);
    expect(body()()).toEqual([280, 220]);
    // Without the rail, the list has its room.
    expect(body({ railShown: false, rail: null })()[0]).toBe(380);
    roomOf(3000);
    expect(body()()).toEqual([380, 400]);
  });

  it("have no divider while they are hidden", () => {
    body({ filesShown: false, railShown: false });
    expect(screen.queryByRole("separator")).toBeNull();
  });
});

describe("the panel beside threads, the overview and your own pull request", () => {
  it.each([
    [LIST, "ArrowRight", 364, 340, 560],
    [OVERVIEW, "ArrowLeft", 300, 240, 480],
    [REVIEWERS, "ArrowLeft", 363, 220, 480],
  ])("sizes $what in its range, and leaves the rest 600px", (panel, wider, usual, min, max) => {
    const open = () => {
      cleanup();
      const { container } = render(
        <WithSidePanel panel={panel} className="row" aside={<aside />}>
          <main />
        </WithSidePanel>,
      );
      return () => (container.firstElementChild as HTMLElement).style.getPropertyValue("--panel-width");
    };
    roomOf(3000);
    const width = open();
    expect(width()).toBe(`${usual}px`);
    press(panel.what, wider === "ArrowRight" ? "ArrowLeft" : "ArrowRight", 20);
    expect(width()).toBe(`${min}px`);
    press(panel.what, wider, 20);
    expect(width()).toBe(`${max}px`);
    roomOf(1050);
    expect(open()()).toBe("450px");
  });
});

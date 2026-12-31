// @vitest-environment jsdom

import { type PipelineRun, runKey } from "@moonvane/pulls/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { bothRuns } from "../../../src/renderer/devops/host.js";
import { RunsInBar } from "../../../src/renderer/devops/pipelines/RunsInBar.js";
import type { Runs } from "../../../src/renderer/devops/pipelines/usePipelines.js";
import { pipelineRuns } from "../../../src/renderer/example/pipelines-data.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import { keyText } from "../../../src/shared/key-map.js";
import { type Place, placeOfItem } from "../../../src/shared/place.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import { rightClick } from "../../helpers/right-click.js";
import "../../helpers/setup-ui-sdk.js";

beforeAll(keepFocus);
afterEach(cleanup);

const NOW = Date.parse("2026-12-20T12:00:00Z");
const all = bothRuns(pipelineRuns(NOW));
const items = all.state === "synced" ? all.items : [];
const only = (...states: PipelineRun["state"][]): Runs =>
  all.state === "synced" ? { ...all, items: items.filter((r) => states.includes(r.state)) } : all;

function Bar({ onShow, ...props }: { runs: Runs; place: Place | null; onShow: (run: string | null) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <RunsInBar {...props} now={NOW} mac open={open} onOpen={setOpen} onShow={onShow} onError={vi.fn()} />
      <input aria-label="Message" />
    </>
  );
}
const loaded = () => import("../../../src/renderer/devops/pipelines/RunsButton.js");
async function show(runs: Runs = all, place: Place | null = null) {
  const onShow = vi.fn();
  await loaded();
  await act(async () => render(<Bar {...{ runs, place, onShow }} />));
  return onShow;
}
const button = () => screen.queryByRole("button", { name: /^Pipelines: ?/ });
const words = () => button()?.querySelector("span")?.textContent;
async function open() {
  act(() => pressKey("Shift+I"));
  return within(await screen.findByRole("dialog", { name: "Pipelines" }));
}

// First, as the button's own file stays loaded from then on.
it("opens the list with a press from before its button had loaded", async () => {
  render(<Bar {...{ runs: all, place: null, onShow: () => {} }} />);
  expect(button()).toBeNull();
  expect((await open()).getByText("5 more passed last")).toBeTruthy();
});

describe("the button", () => {
  it.each([
    ["Pipelines: 2 failed · 2 run", all],
    ["Pipelines: 2 run", only("running", "queued", "passed")],
    ["Pipelines: 1 waits", only("queued", "passed")],
    ["Pipelines: All passed", only("passed")],
  ])("says %s", async (says, runs) => {
    await show(runs);
    expect(words()).toBe(says);
  });

  it("tells its key after its words, as the other buttons do", async () => {
    await show();
    expect(screen.getByRole("button", { name: /^Pipelines: ?2 failed · 2 run ?⇧I$/ })).toBeTruthy();
  });

  it("counts only the runs of the place that the title bar shows", async () => {
    await show(all, placeOfItem({ organization: "example-labs/atlas", project: "atlas" }));
    expect(words()).toBe("Pipelines: 1 failed · 1 runs");
  });

  it("isn't there before the first read, without a sign-in or where nothing has run", async () => {
    for (const runs of [{ state: "syncing" }, { state: "signed-out" }, only()] as Runs[]) {
      await show(runs);
      expect(button()).toBeNull();
      cleanup();
    }
  });

  it.each([
    ["every run was cancelled", { ...all, items: items.map((r) => ({ ...r, state: "cancelled" })) }],
    [
      "some couldn't be read",
      { ...only("passed"), failures: [{ organization: "GitHub", error: "It answered 500", partial: false }] },
    ],
  ])("doesn't say that all passed when %s", async (_, runs) => {
    await show(runs as Runs);
    expect(screen.getByRole("button", { name: /^Pipelines ?⇧I/ }).querySelector('[data-state="idle"]')).toBeTruthy();
  });

  it.each(NEW_KEYS)("opens the list with %s once that is its key, and shows it", async (key) => {
    bindKeys({ "window.pipelines": key });
    await show();
    expect(button()?.textContent).toContain(keyText(key, true));
    act(() => pressKey(key));
    expect(await screen.findByRole("dialog", { name: "Pipelines" })).toBeTruthy();
  });

  it("leaves its key to a message you write", async () => {
    await show();
    const box = screen.getByRole("textbox");
    box.focus();
    fireEvent.keyDown(box, { key: "I", shiftKey: true });
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("the short list", () => {
  const rows = (list: Awaited<ReturnType<typeof open>>, name: string) =>
    within(list.getByRole("region", { name })).getAllByRole("button");

  it("has what runs, how far it came, and what failed last with the step that broke", async () => {
    await show();
    const list = await open();
    expect(list.getByText("2 failed, 2 run, 1 waits")).toBeTruthy();
    expect(rows(list, "Running").map((r) => r.textContent)).toEqual([
      expect.stringContaining("atlas · CI on main · 3 of 5 jobs done"),
      expect.stringContaining("shop-api · api-ci on !1493 · 1 of 4 jobs done"),
      expect.stringContaining("waits to start"),
    ]);
    const [first] = rows(list, "Failed last");
    expect(first?.textContent).toContain("web-ci on main · Anna L.");
    expect(first?.textContent).toContain("Failed in Run the unit tests");
    expect(first?.textContent).toContain("12m ago");
    expect(list.getByText("5 more passed last")).toBeTruthy();
  });

  it("starts on its first run, and shows the one you press in the Pipelines tab", async () => {
    const onShow = await show();
    const list = await open();
    expect(document.activeElement).toBe(rows(list, "Running")[0]);
    const failed = items.find((r) => r.title === "Show VAT on every line");
    fireEvent.click(list.getByRole("button", { name: /^Show VAT on every line/ }));
    expect(onShow).toHaveBeenCalledExactlyOnceWith(failed && runKey(failed));
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
  });

  it.each(["A", ...NEW_KEYS])("goes to all of them with %s", async (key) => {
    bindKeys({ "pipelines.all": key });
    const onShow = await show();
    const list = await open();
    expect(list.getByRole("button", { name: /^See all in Work/ }).textContent).toContain(keyText(key, true));
    act(() => pressKey(key));
    expect(onShow).toHaveBeenCalledExactlyOnceWith(null);
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
  });

  it("says so when nothing runs or failed, and where it looked", async () => {
    await show(only("passed"), placeOfItem({ organization: "example-labs/tidy-cli", project: "tidy-cli" }));
    const list = await open();
    expect(list.getByText(/^All passed in .*tidy-cli$/)).toBeTruthy();
    expect(list.getByText("Nothing runs now, and nothing failed last.")).toBeTruthy();
    expect(list.getByText("2 passed last")).toBeTruthy();
  });

  it("keeps the focus on a run that ends while it is open, and on the first row once that is gone", async () => {
    const [first] = items.filter((r) => r.state === "running");
    const ends = (state: PipelineRun["state"]) =>
      ({ ...all, items: items.map((r) => (r === first ? { ...r, state, finished: r.queued } : r)) }) as Runs;
    const bar = (runs: Runs) => <Bar {...{ runs, place: null, onShow: () => {} }} />;
    const { rerender } = render(bar(all));
    const list = await open();
    const its = list.getByRole("button", { name: new RegExp(`^${first?.title}.*jobs done`) });
    act(() => its.focus());
    rerender(bar(ends("failed")));
    expect(rows(list, "Failed last")).toContain(document.activeElement);
    expect(document.activeElement?.textContent).toContain(first?.title);
    rerender(bar(ends("passed")));
    expect(document.activeElement).toBe(rows(list, "Running")[0]);
  });

  it("doesn't open by itself once there are runs again", async () => {
    const bar = (runs: Runs) => <Bar {...{ runs, place: null, onShow: () => {} }} />;
    const { rerender } = render(bar(all));
    await open();
    rerender(bar({ state: "signed-out" }));
    rerender(bar(all));
    expect(button()?.getAttribute("aria-expanded")).toBe("false");
  });

  it("says when some runs couldn't be read", async () => {
    await show({ ...all, failures: [{ organization: "GitHub", error: "It answered 500", partial: false }] } as Runs);
    expect((await open()).getByText(/^Some runs couldn't be read/)).toBeTruthy();
  });
});

it("opens a run and copies its link from its row's menu", async () => {
  const writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const onShow = await show();
  const run = items.find((r) => r.state === "failed") as PipelineRun;
  const row = (await open()).getByRole("button", { name: new RegExp(run.title) });
  const menu = await rightClick(row, new RegExp(run.pipeline));
  expect(menu.rows).toEqual(["Open↵", expect.stringMatching(/^Open (on GitHub|in Azure DevOps)$/), "Copy link"]);
  menu.pick(/^Copy link/);
  expect(writeText).toHaveBeenCalledWith(run.url);
  (await rightClick(row, new RegExp(run.pipeline))).pick(/^Open↵?$/);
  expect(onShow).toHaveBeenCalledExactlyOnceWith(runKey(run));
});

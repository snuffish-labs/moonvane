// @vitest-environment jsdom

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { performanceDay } from "../../../src/renderer/example/performance-data.js";
import { PerformanceFoot } from "../../../src/renderer/performance/PerformanceFoot.js";
import { PerformanceView } from "../../../src/renderer/performance/PerformanceView.js";
import { PERFORMANCE_START } from "../../../src/renderer/performance/place.js";
import { keepFocus } from "../../../src/renderer/window/focus.js";
import type { PerformanceBridge, Timeline } from "../../../src/shared/performance.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { renderInApp } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";

beforeAll(keepFocus);
afterEach(cleanup);

const NOW = Date.now();
const { day, hour, usedNow, sessions: infos } = performanceDay(NOW);
const sessions = infos.map(({ id, link = "", title, cwd }) => ({
  ...{ id, link, name: title ?? "", ring: "idle" as const, path: cwd },
}));
const bridge = (more: Partial<PerformanceBridge> = {}): PerformanceBridge => ({
  timeline: vi.fn(async () => day),
  now: vi.fn(async () => usedNow),
  hour: (fn) => {
    fn(hour);
    return () => undefined;
  },
  ...more,
});

function View(props: Partial<ComponentProps<typeof PerformanceView>>) {
  const [at, onAt] = useState(PERFORMANCE_START);
  return (
    <PerformanceView
      {...{ performance: bridge(), sessions, now: NOW, at, onAt, onSession: () => undefined }}
      {...props}
    />
  );
}
const region = () => screen.getByRole("region", { name: "Performance" });
const row = (name: string) => screen.getByRole("button", { name }).closest(".kd-list-row") as HTMLElement;
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });
const note = () => region().querySelector(".kd-performance-note:last-child")?.textContent;

it("shows what each session and part uses now, and goes to the session", async () => {
  const onSession = vi.fn();
  renderInApp(<View onSession={onSession} />);
  await screen.findByRole("button", { name: "Cart total rounding" });
  await waitFor(() => expect(within(row("Cart total rounding")).getByText("1.9 GB")).toBeTruthy());
  expect(note()).toMatch(/^The lanes show CPU, up to 200 %, which is two cores\. The numbers are those now: \d+ %/);
  fireEvent.doubleClick(screen.getByRole("button", { name: "Search filters" }));
  expect(onSession).toHaveBeenCalledWith("3");
});

it("goes to the slow moments, says what stood still, and comes back to now", async () => {
  renderInApp(<View />);
  await screen.findByRole("button", { name: "Window" });
  screen.getByRole("button", { name: "Window" }).focus();
  press("[");
  expect(await screen.findByText("The window stood still for 640 ms")).toBeTruthy();
  expect(note()).toContain("The numbers are those at the line");
  expect(within(row("Window")).getByText("301 MB")).toBeTruthy();
  press("[");
  expect(await screen.findByText("MoonVane stood still for 310 ms")).toBeTruthy();
  press("l");
  expect(screen.queryByText("MoonVane stood still for 310 ms")).toBeNull();
  press("n");
  expect(note()).toContain("those now");
});

it("opens a session to its processes, and shows memory", async () => {
  renderInApp(<View />);
  (await screen.findByRole("button", { name: /Cart total rounding/ })).focus();
  press("o");
  expect(await screen.findByText("vitest")).toBeTruthy();
  press("m");
  expect(note()).toMatch(/^The lanes show memory, up to 1\.9 GB\./);
  press("o");
  expect(screen.queryByText("vitest")).toBeNull();
});

it("answers to the keys you gave it, and has them at its foot", async () => {
  bindKeys({ "performance.open": "Q", "performance.memory": "Mod+M", "performance.now": "%" });
  renderInApp(<View />);
  (await screen.findByRole("button", { name: /Cart total rounding/ })).focus();
  press("o");
  press("m");
  expect(screen.queryByText("vitest")).toBeNull();
  press("q");
  expect(await screen.findByText("vitest")).toBeTruthy();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "m", ctrlKey: true });
  expect(note()).toMatch(/^The lanes show memory/);
  press("[");
  press("%");
  expect(note()).toContain("those now");
  expect(region().querySelector(".kd-keys-bar")?.textContent).toMatch(/Qopen to its.*CtrlMlanes show CPU.*%now/);
});

it("reads the time you pick with Tab", async () => {
  const timeline = vi.fn(async () => day);
  renderInApp(<View performance={bridge({ timeline })} />);
  (await screen.findByRole("button", { name: "Window" })).focus();
  expect(timeline).toHaveBeenCalledWith("10 minutes");
  press("Tab");
  await waitFor(() => expect(timeline).toHaveBeenLastCalledWith("Today"));
});

it("says why the record can't be read", async () => {
  const timeline = async (): Promise<Timeline> => {
    throw new Error("EACCES: permission denied");
  };
  renderInApp(<View performance={bridge({ timeline })} />);
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn’t read the record: EACCES: permission denied");
});

const Foot = (props: Partial<ComponentProps<typeof PerformanceFoot>>) => (
  <PerformanceFoot
    {...{ performance: bridge(), sessions, onOpen: () => undefined, onError: () => undefined }}
    {...props}
  />
);

it("has everything together at the sidebar's foot, which leads to the view and shows the busiest", async () => {
  const onOpen = vi.fn();
  renderInApp(<Foot onOpen={onOpen} />);
  const line = screen.getByRole("button", { name: /^Performance: CPU \d+ %, 3\.\d GB$/ });
  fireEvent.click(line);
  expect(onOpen).toHaveBeenCalledOnce();
  act(() => line.focus());
  expect(await screen.findByText("Cart total rounding", undefined, { timeout: 3000 })).toBeTruthy();
  expect(screen.getByText("2 other sessions, 775 MB")).toBeTruthy();
  expect(screen.getByText("The window stood still for 640 ms")).toBeTruthy();
});

it("has no line before the first reading, and says why there is none", () => {
  const onError = vi.fn();
  renderInApp(
    <Foot
      performance={bridge({ hour: (_, failed) => (failed(new Error("no table")), () => undefined) })}
      onError={onError}
    />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(onError).toHaveBeenCalledWith("Couldn’t read what MoonVane uses: no table");
});

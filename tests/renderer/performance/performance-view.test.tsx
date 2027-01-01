// @vitest-environment jsdom

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { performanceDay } from "../../../src/renderer/example/performance-data.js";
import { Lane } from "../../../src/renderer/performance/Lane.js";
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
  improve: vi.fn(async () => ({ checkout: "/me/moonvane", readings: "/p/readings-1.jsonl", folder: "/p" })),
  hour: (fn) => {
    fn(hour);
    return () => undefined;
  },
  warnings: (fn) => {
    fn([]);
    return () => undefined;
  },
  stopProcess: vi.fn(async () => undefined),
  onOpen: () => () => undefined,
  ...more,
});

type ViewProps = ComponentProps<typeof PerformanceView>;
/** In a window that stays when another view shows. */
function View({
  improve,
  away,
  ...props
}: Partial<ViewProps> & { improve?: Partial<ViewProps["improving"]>; away?: boolean }) {
  const [at, onAt] = useState(PERFORMANCE_START);
  const [starting, onStarting] = useState(false);
  const none = () => undefined;
  if (away) return null;
  return (
    <PerformanceView
      {...{ performance: bridge(), sessions, now: NOW, at, onAt, onSession: none }}
      improving={{ starting, onStarting, start: async () => "9", onStarted: none, onFailed: none, ...improve }}
      {...props}
    />
  );
}
/** An answer that comes when the test says so. */
function promised<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (why: Error) => void = () => undefined;
  const promise = new Promise<T>((done, failed) => {
    resolve = done;
    reject = failed;
  });
  return { promise, resolve, reject };
}
/** The hour as main sends it: once for who listens, then with each reading. */
function said() {
  let send: () => void = () => undefined;
  const hourOf: PerformanceBridge["hour"] = (fn) => {
    send = () => fn(hour);
    send();
    return () => {
      send = () => undefined;
    };
  };
  return { hour: hourOf, another: () => send() };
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

it("starts a session in the checkout of MoonVane with the readings of the slow moment, on a press alone", async () => {
  const [start, onStarted] = [vi.fn(async () => "9"), vi.fn()];
  const performance = bridge();
  renderInApp(<View performance={performance} improve={{ start, onStarted }} />);
  (await screen.findByRole("button", { name: "Window" })).focus();
  press("[");
  expect(performance.improve).not.toHaveBeenCalled();
  press("i");
  await waitFor(() => expect(onStarted).toHaveBeenCalledOnce());
  const at = day.slow.at(-1)?.at ?? 0;
  expect(performance.improve).toHaveBeenCalledWith(at - 300_000, expect.any(Number));
  const [id, message, stays] = onStarted.mock.calls[0] ?? [];
  expect(start).toHaveBeenCalledWith("/me/moonvane", ["/p"], message);
  expect([id, stays]).toEqual(["9", true]);
  expect(message).toMatch(/^The window stood still for 640 ms at \d{4}-/);
  expect(message).toContain("/p/readings-1.jsonl");
  expect(message).toContain("Never write the names, folders or commands of my other projects");
});

const improveButton = () => screen.findByRole<HTMLButtonElement>("button", { name: /^Improve MoonVane with Claude/ });

it("starts one session at a time, and leaves you where you went meanwhile", async () => {
  const started = promised<string>();
  const [start, onStarted] = [vi.fn(() => started.promise), vi.fn()];
  const performance = bridge();
  const view = (away: boolean) => <View {...{ performance, away, improve: { start, onStarted } }} />;
  const { rerender } = renderInApp(view(false));
  fireEvent.click(await improveButton());
  await screen.findByText("Starting a session in your checkout of MoonVane…");
  rerender(view(true));
  rerender(view(false));
  expect((await improveButton()).disabled).toBe(true);
  press("i");
  await act(async () => started.resolve("9"));
  expect(start).toHaveBeenCalledOnce();
  expect(onStarted).toHaveBeenCalledWith("9", expect.stringContaining("in the last 10 minutes"), false);
  await waitFor(async () => expect((await improveButton()).disabled).toBe(false));
});

it("says why no session started, also to who left meanwhile", async () => {
  const none = "None of the folders is a checkout.";
  const onFailed = vi.fn();
  const here = renderInApp(
    <View performance={bridge({ improve: async () => Promise.reject(new Error(none)) })} improve={{ onFailed }} />,
  );
  fireEvent.click(await improveButton());
  expect((await screen.findByRole("alert")).textContent).toBe(`Couldn’t start a session: ${none}`);
  expect(onFailed).not.toHaveBeenCalled();
  here.unmount();

  const checkout = promised<never>();
  const performance = bridge({ improve: () => checkout.promise });
  const { rerender } = renderInApp(<View performance={performance} improve={{ onFailed }} />);
  fireEvent.click(await improveButton());
  rerender(<View away performance={performance} improve={{ onFailed }} />);
  await act(async () => checkout.reject(new Error(none)));
  expect(onFailed).toHaveBeenCalledWith(none);
});

it("answers to the keys you gave it, and has them at its foot", async () => {
  bindKeys({
    "performance.open": "Q",
    "performance.memory": "Mod+M",
    "performance.now": "%",
    "performance.improve": "F2",
  });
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

it("keeps the time you picked last when an answer for another comes late", async () => {
  const late = promised<Timeline>();
  const timeline = vi.fn((span: string) => (span === "Today" ? late.promise : Promise.resolve(day)));
  renderInApp(<View performance={bridge({ timeline })} />);
  (await screen.findByRole("button", { name: "Window" })).focus();
  press("Tab");
  await waitFor(() => expect(timeline).toHaveBeenLastCalledWith("Today"));
  fireEvent.keyDown(document.body, { key: "Tab", shiftKey: true });
  await screen.findByRole("button", { name: "Window" });
  await act(async () => late.resolve(day));
  expect(screen.queryByText("Reading the record…")).toBeNull();
});

it("keeps the row that has the focus as the picked one when another comes over it", async () => {
  const timeline = vi.fn(async () => day);
  const readings = said();
  renderInApp(<View performance={bridge({ timeline, hour: readings.hour })} />);
  (await screen.findByRole("button", { name: /Cart total rounding/ })).focus();
  const cart = day.sessions.cart ?? [];
  const busier = { ...day.sessions, search: cart.map((its) => its && { ...its, cpu: its.cpu * 2 }) };
  timeline.mockImplementation(async () => ({ ...day, sessions: busier }));
  act(readings.another);
  const names = () => [...region().querySelectorAll(".kd-list-title")].map((title) => title.textContent?.trim());
  await waitFor(() => expect(names()[0]).toBe("Search filters"));
  expect(row("Cart total rounding").closest("li")?.dataset.picked).toBe("true");
});

it("reads the record again with each reading, but a week only once a step has passed", async () => {
  const [readings, timeline] = [said(), vi.fn(async () => day)];
  renderInApp(<View performance={bridge({ timeline, hour: readings.hour })} />);
  await screen.findByRole("button", { name: "Window" });
  const before = timeline.mock.calls.length;
  await act(async () => readings.another());
  expect(timeline).toHaveBeenCalledTimes(before + 1);
  fireEvent.click(screen.getByRole("radio", { name: "7 days" }));
  await waitFor(() => expect(timeline).toHaveBeenLastCalledWith("7 days"));
  await act(async () => readings.another());
  expect(timeline).toHaveBeenCalledTimes(before + 2);
});

it("stays on the row you were on when ⇥ shows another time, and tells steps of half a minute apart", async () => {
  renderInApp(<View performance={bridge({ timeline: async () => ({ ...day, step: 30_000 }) })} />);
  (await screen.findByRole("button", { name: "Main" })).focus();
  press("h");
  expect(note()).toMatch(/at the line, \d+:\d\d:\d\d/);
  press("Tab");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Main" })));
});

it("finds the row again after two ⇥ in a row, and leaves you where you went before the record came", async () => {
  const week = promised<Timeline>();
  const never = new Promise<Timeline>(() => undefined);
  const timeline = (span: string) => ({ Today: never, "7 days": week.promise })[span] ?? Promise.resolve(day);
  // The window's main area takes the focus when a row that had it goes.
  const { unmount } = renderInApp(
    <main tabIndex={-1} data-view-focus>
      <View performance={bridge({ timeline })} />
    </main>,
  );
  (await screen.findByRole("button", { name: "Main" })).focus();
  press("Tab");
  press("Tab");
  await act(async () => week.resolve(day));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Main" }));
  unmount();

  const today = promised<Timeline>();
  const slow = (span: string) => (span === "Today" ? today.promise : Promise.resolve(day));
  renderInApp(
    <>
      <View performance={bridge({ timeline: slow })} />
      <input aria-label="Elsewhere" />
    </>,
  );
  (await screen.findByRole("button", { name: "Main" })).focus();
  press("Tab");
  screen.getByLabelText("Elsewhere").focus();
  await act(async () => today.resolve(day));
  expect(document.activeElement).toBe(screen.getByLabelText("Elsewhere"));
});

it("has the times over the lanes when its rows come after the record", async () => {
  const now = promised<typeof usedNow>();
  const empty = { ...day, sessions: {}, parts: {}, processes: {}, slow: [] };
  renderInApp(<View sessions={[]} performance={bridge({ timeline: async () => empty, now: () => now.promise })} />);
  await waitFor(() => expect(note()).toBeTruthy());
  await act(async () => now.resolve(usedNow));
  await screen.findByRole("button", { name: "Main" });
  expect(region().querySelector(".kd-performance-times")).toBeTruthy();
});

it("draws a lone reading at the end inside its lane", () => {
  const { container } = renderInApp(
    <Lane lane={[null, null, { cpu: 1, mb: 5 }]} of="cpu" most={2} steps={3} label="one" />,
  );
  expect(container.querySelector(".kd-lane-line")?.getAttribute("d")).toBe("M1 11.00L2 11.00");
  // Its base ends where the lane does, at now.
  expect(container.querySelector(".kd-lane-floor")?.getAttribute("d")).toBe("M0 22H2");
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
  line.focus();
  fireEvent.click(line);
  expect(onOpen).toHaveBeenCalledOnce();
  // The view's keys would do nothing while the line had the focus.
  expect(document.activeElement).toBe(document.body);
  act(() => line.focus());
  expect(await screen.findByText("Cart total rounding", undefined, { timeout: 3000 })).toBeTruthy();
  expect(screen.getByText("2 other sessions, 775 MB")).toBeTruthy();
  expect(screen.getByText("The window stood still for 640 ms")).toBeTruthy();
});

it("keeps its card away when you press before it opens", async () => {
  renderInApp(<Foot />);
  const line = screen.getByRole("button", { name: /^Performance: CPU/ });
  const over = () => fireEvent.pointerEnter(line, { pointerType: "mouse" });
  over();
  fireEvent.click(line);
  await act(() => new Promise((done) => setTimeout(done, 1200)));
  expect(screen.queryByText("MoonVane itself")).toBeNull();
  // As after ↵ on it, which has no pointer to leave.
  over();
  expect(await screen.findByText("MoonVane itself", undefined, { timeout: 3000 })).toBeTruthy();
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

it("names those that are busiest now, not over the hour", async () => {
  const busy = (now: number) =>
    hour.sessions.docs?.map((_, i, all) => ({ cpu: i === all.length - 1 ? now : 1, mb: 100 }));
  const names = ["a", "b", "c", "d"];
  const late = hour.sessions.docs?.map((_, i, all) => (i === all.length - 1 ? { cpu: 1.9, mb: 900 } : null));
  const its = { ...Object.fromEntries(names.map((name) => [name, busy(0.02)])), late } as Timeline["sessions"];
  const runs = [...names, "late"].map((name) => ({ id: name, link: name, name, ring: "idle" as const }));
  renderInApp(
    <Foot sessions={runs} performance={bridge({ hour: (fn) => (fn({ ...hour, sessions: its }), () => undefined) })} />,
  );
  act(() => screen.getByRole("button").focus());
  expect(await screen.findByText("late", undefined, { timeout: 3000 })).toBeTruthy();
  expect(screen.getByText("1 other session, 100 MB")).toBeTruthy();
});

it("shows a high-usage warning strip over the lanes and stops the child process after confirmation", async () => {
  const stopProcess = vi.fn(async () => undefined);
  const warning = {
    session: sessions[0]?.link ?? "cart",
    pid: 4242,
    name: "vitest",
    kind: "cpu" as const,
    cpu: 1.85,
    mb: 640,
    forMs: 180_000,
  };
  renderInApp(
    <View
      performance={bridge({
        warnings: (fn) => {
          fn([warning]);
          return () => undefined;
        },
        stopProcess,
      })}
    />,
  );
  await screen.findByText(/vitest has used 185 % CPU for 3 min/);
  fireEvent.click(screen.getByRole("button", { name: "Stop process…" }));
  const dialog = await screen.findByRole("dialog", { name: "Stop vitest?" });
  expect(dialog.textContent).toContain("PID 4242");
  expect(dialog.textContent).toContain("Claude Code stays running");
  fireEvent.click(within(dialog).getByRole("button", { name: "Stop process" }));
  await waitFor(() => expect(stopProcess).toHaveBeenCalledExactlyOnceWith(warning.session, 4242));
});

it("shows a Stop button only on live stoppable child processes and highlights PerformanceFoot on warnings", async () => {
  const sessionLink = sessions[0]?.link ?? "cart";
  const liveNow = {
    ...usedNow,
    processes: [
      { of: sessionLink, name: "Claude Code", cpu: 0.2, mb: 300, pid: 100 },
      { of: sessionLink, name: "vitest", cpu: 1.4, mb: 500, pid: 555, stoppable: true as const },
    ],
  };
  const stopProcess = vi.fn(async () => undefined);
  renderInApp(<View performance={bridge({ now: vi.fn(async () => liveNow), stopProcess })} />);
  const sessionBtn = await screen.findByRole("button", { name: sessions[0]?.name ?? "Cart total rounding" });
  fireEvent.click(sessionBtn);
  press("o");
  const stopBtn = await screen.findByRole("button", { name: "Stop vitest" });
  expect(screen.queryByRole("button", { name: "Stop Claude Code" })).toBeNull();
  fireEvent.click(stopBtn);
  const dialog = await screen.findByRole("dialog", { name: "Stop vitest?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Stop process" }));
  await waitFor(() => expect(stopProcess).toHaveBeenCalledExactlyOnceWith(sessionLink, 555));

  cleanup();
  renderInApp(
    <Foot
      performance={bridge({
        warnings: (fn) => {
          fn([{ session: sessionLink, pid: 555, name: "vitest", kind: "cpu", cpu: 1.4, mb: 500, forMs: 120_000 }]);
          return () => undefined;
        },
      })}
    />,
  );
  const footBtn = screen.getByRole("button", { name: /warning: vitest/ });
  expect(footBtn.getAttribute("data-warning")).toBe("true");
});

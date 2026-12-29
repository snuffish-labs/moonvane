// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppPane, SET_UP } from "../../../src/renderer/app-pane/AppPane.js";
import { APP_SCREENS, type AppPage, type AppServer, type AppServers, NEW_PAGE } from "../../../src/shared/app-pane.js";
import "../../helpers/setup-ui-sdk.js";

const web: AppServer = {
  name: "web",
  command: "npm run dev",
  address: "http://localhost:5173",
  state: "off",
  why: null,
};
const page: AppPage = { ...NEW_PAGE, url: "http://localhost:5173/" };

/** Main's side of the pane: what it holds, and how it says so. */
let servers: AppServer[];
let wrong: AppServers["wrong"];
let said: { page: (page: AppPage | null) => void; servers: (session: string) => void };
let app: Record<"start" | "stop" | "go" | "step" | "screen" | "place" | "focus" | "close", ReturnType<typeof vi.fn>>;

beforeEach(() => {
  servers = [web];
  wrong = null;
  const done = () => vi.fn(async () => undefined);
  app = {
    start: done(),
    stop: done(),
    go: done(),
    step: done(),
    screen: done(),
    place: done(),
    focus: done(),
    close: done(),
  };
  said = { page: () => undefined, servers: () => undefined };
  const on = (what: "page" | "servers", fn: (now: never) => void) => {
    said = { ...said, [what]: fn };
    return () => undefined;
  };
  vi.stubGlobal("moonvane", {
    app: {
      ...app,
      servers: async (): Promise<AppServers> => ({ list: servers, wrong }),
      output: async () => "Error: Cannot find module 'pg'\n",
      picture: async () => null,
      onServers: (fn: (session: string) => void) => on("servers", fn),
      page: (_: string, fn: (page: AppPage | null) => void) => on("page", fn),
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function mount(first: AppPage | null = null) {
  const onAsk = vi.fn();
  const head = document.body.appendChild(document.createElement("div"));
  const pane = (busy: boolean) => <AppPane session="s1" busy={busy} head={head} onAsk={onAsk} />;
  const { rerender, unmount } = render(pane(false));
  await act(async () => said.page(first));
  return { onAsk, unmount, turn: (busy: boolean) => act(async () => rerender(pane(busy))) };
}
const nowServers = (...list: AppServer[]) => {
  servers = list;
  return act(async () => said.servers("s1"));
};
const nowPage = (now: Partial<AppPage> | null) => act(async () => said.page(now && { ...page, ...now }));
const click = (name: string | RegExp) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const address = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Address" });

it("starts a server, says how it does and stops it", async () => {
  await mount();
  await click("Start: web");
  expect(app.start).toHaveBeenCalledWith("s1", "web");
  await nowServers({ ...web, state: "starting" });
  expect(screen.getByText("Starting. Nothing answers at localhost:5173 yet.")).toBeTruthy();
  await click("Stop: web");
  expect(app.stop).toHaveBeenCalledWith("s1", "web");
});

it("says why a server can't start, and what one that ended wrote", async () => {
  await mount();
  app.start.mockRejectedValueOnce(new Error("Something else uses port 5173."));
  await click("Start: web");
  expect(screen.getByRole("alert").textContent).toBe("Something else uses port 5173.");
  await nowServers({ ...web, state: "ended", why: "It ended with exit code 1." });
  expect(screen.getByText("It ended with exit code 1.")).toBeTruthy();
  expect(screen.getByRole("region", { name: "What web wrote" }).textContent).toContain("Cannot find module 'pg'");
  await click("Start again: web");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("goes where the address line says, and keeps what you typed when it can't", async () => {
  await mount(page);
  expect(address().value).toBe("localhost:5173");
  fireEvent.change(address(), { target: { value: "example.com" } });
  app.go.mockRejectedValueOnce(new Error("The pane opens only addresses on this computer."));
  await act(async () => void fireEvent.submit(address()));
  expect(app.go).toHaveBeenCalledWith("s1", "example.com");
  expect(screen.getByRole("alert").textContent).toContain("only addresses on this computer");
  expect(address().value).toBe("example.com");
  fireEvent.change(address(), { target: { value: "localhost:5173/cart" } });
  await act(async () => void fireEvent.submit(address()));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(address().value).toBe("localhost:5173");
  fireEvent.change(address(), { target: { value: "local" } });
  fireEvent.keyDown(address(), { key: "Escape" });
  expect(address().value).toBe("localhost:5173");
});

it("goes back only when there is a page to go back to", async () => {
  await mount(page);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Back" }).disabled).toBe(true);
  await nowPage({ url: "http://localhost:5173/cart", back: true });
  expect(address().value).toBe("localhost:5173/cart");
  await click("Back");
  expect(app.step).toHaveBeenCalledWith("s1", "back");
});

it("starts the server that a page waits for, and loads the page once it answers", async () => {
  await mount({ ...page, failed: "Nothing answers there." });
  await click("Start web");
  expect(app.start).toHaveBeenCalledWith("s1", "web");
  await nowServers({ ...web, state: "running" });
  expect(app.step).toHaveBeenCalledWith("s1", "reload");
  // It stays the page you were on.
  expect(app.go).not.toHaveBeenCalled();
});

it("tries again a page that none of the servers has", async () => {
  await mount({ ...page, url: "http://localhost:9000/", failed: "Nothing answers there." });
  expect(screen.getByText("None of this project's servers")).toBeTruthy();
  await click("Try again");
  expect(app.step).toHaveBeenCalledWith("s1", "reload");
});

it("leaves an address outside this computer to the browser", async () => {
  await mount({ ...page, refused: "https://example.com/pay" });
  const link = screen.getByRole("link", { name: "Open in the browser" });
  expect(link.getAttribute("href")).toBe("https://example.com/pay");
});

it("stops every server MoonVane runs and closes the page, from the stage's head", async () => {
  servers = [
    { ...web, state: "running" },
    { ...web, name: "yours", command: null, address: "http://localhost:4000", state: "running" },
  ];
  await mount(page);
  await click("Stop");
  expect(app.stop.mock.calls).toEqual([["s1", "web"]]);
  expect(app.close).toHaveBeenCalledWith("s1");
  await nowServers(web);
  await nowPage(null);
  expect(screen.queryByRole("button", { name: /^(Stop|Close)$/ })).toBeNull();
});

it("shows the servers in the page's place and gives it back", async () => {
  servers = [{ ...web, state: "running" }];
  await mount(page);
  const shown = () => screen.queryByRole("group", { name: /^The app's page/ });
  expect(shown()).not.toBeNull();
  await click("Servers");
  expect(shown()).toBeNull();
  expect(within(screen.getByRole("list", { name: "Servers" })).getByText("web")).toBeTruthy();
  await click("Open: web");
  expect(shown()).not.toBeNull();
  await click("Servers");
  fireEvent.change(address(), { target: { value: "localhost:5173/cart" } });
  await act(async () => void fireEvent.submit(address()));
  expect(shown()).not.toBeNull();
});

it("gives the page the keyboard on Enter", async () => {
  await mount(page);
  fireEvent.keyDown(screen.getByRole("group", { name: /^The app's page/ }), { key: "Enter" });
  expect(app.focus).toHaveBeenCalledWith("s1");
});

it("asks Claude to say how the app starts, and sees it once the turn is over", async () => {
  servers = [];
  const { onAsk, turn } = await mount();
  await click("Ask Claude to set it up");
  expect(onAsk).toHaveBeenCalledWith(SET_UP);
  await turn(true);
  servers = [web];
  await turn(false);
  expect(screen.getByRole("button", { name: "Start: web" })).toBeTruthy();
});

it("says what is wrong in the file, asks Claude to fix it, and can still stop what runs", async () => {
  servers = [{ ...web, state: "running" }];
  wrong = "launch.json isn't JSON: Unexpected token";
  const { onAsk } = await mount();
  expect(screen.getByText(wrong)).toBeTruthy();
  await click("Ask Claude to fix it");
  expect(onAsk).toHaveBeenCalledWith(expect.stringContaining("Unexpected token"));
  await click("Stop");
  expect(app.stop).toHaveBeenCalledWith("s1", "web");
});

it("says what Claude does with the page while it does, and what is wrong in its console", async () => {
  servers = [{ ...web, state: "running" }];
  await mount({ ...page, act: "clicks Refund 228.97", errors: 1 });
  const foot = () => screen.getByRole("button", { name: "Servers" }).parentElement?.textContent;
  expect(foot()).toBe("Claude clicks Refund 228.97✗ 1 error in the consoleServers");
  await act(async () => said.page({ ...page, errors: 2 }));
  expect(foot()).toBe("web Runs on localhost:5173✗ 2 errors in the consoleServers");
});

it("shows the size main lays the page out in, and asks it for another", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 600));
  await mount({ ...page, screen: { ...APP_SCREENS.phone } });
  // Each change comes with a new copy of the size, which must not take the page away.
  app.place.mockClear();
  await act(async () => said.page({ ...page, screen: { ...APP_SCREENS.phone }, errors: 1 }));
  expect(app.place).not.toHaveBeenCalled();
  await click("Screen size: Phone");
  await act(async () => void fireEvent.click(screen.getByRole("menuitemradio", { name: /^Tablet/ })));
  expect(app.screen).toHaveBeenCalledWith("s1", "tablet");
});

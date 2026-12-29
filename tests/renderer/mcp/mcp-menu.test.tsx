// @vitest-environment jsdom
import { EMPTY_USAGE, type McpServerInfo } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { barWords, McpMenu } from "../../../src/renderer/mcp/McpMenu.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(cleanup);

const server = (name: string, status: McpServerInfo["status"], over: Partial<McpServerInfo> = {}): McpServerInfo => ({
  ...{ name, status, from: "user", tools: [] },
  ...over,
});
const playwright = server("playwright", "connected", {
  tools: [{ name: "browser_click", does: "changes" }, { name: "browser_snapshot", does: "reads" }, { name: "wait" }],
});
const FIVE = [
  playwright,
  server("Linear", "connected", { from: "claudeai", tools: [{ name: "list_issues" }] }),
  server("figma", "disabled"),
  server("sentry", "needs-auth"),
  server("postgres", "failed", { from: "project", error: "spawn uvx ENOENT" }),
];

function menu(
  servers: McpServerInfo[] | null,
  over: Partial<SessionSnapshot> = {},
  said: SessionSnapshot["mcp"]["said"] = null,
) {
  const ask = vi.fn();
  const session = {
    info: { id: "1", cwd: "/Users/me/work/shop-web", state: "running", startedAt: 1 },
    ...{ connected: true, unreachable: false, since: 1, ring: "idle", status: "Idle", usage: EMPTY_USAGE },
    ...{ approval: null, card: null, proposes: null, settings: null, projectSettings: null, starting: false },
    mcp: { servers, said },
    ...over,
  } as SessionSnapshot;
  render(<McpMenu mac session={session} ask={ask} />);
  return ask;
}
const item = () => screen.queryByRole("button", { name: /^MCP/ });
const open = () => fireEvent.click(item() as HTMLElement);
const rowOf = (name: string) =>
  within(screen.getAllByRole("listitem").find((li) => li.textContent?.includes(name)) as HTMLElement);

it("says in the bar how the servers do", () => {
  expect(barWords([])).toBe("none");
  expect(barWords([playwright])).toBe("1");
  expect(barWords([playwright, server("figma", "disabled")])).toBe("1 of 2");
  expect(barWords(FIVE)).toBe("2 of 5 need you");
  expect(barWords(FIVE.slice(0, 4))).toBe("1 of 4 needs you");
  expect(barWords([...FIVE, server("docs", "pending")])).toBe("starting 1 of 6");
});

it("shows only for a running session that has said which servers it has, and that runs with yours", () => {
  const settings = { model: null, effort: null, mode: null, models: [], readOnly: false };
  for (const [servers, over] of [
    [null, {}],
    [FIVE, { connected: false }],
    [FIVE, { settings: { ...settings, readOnly: true } }],
    [FIVE, { settings: { ...settings, coordinator: true } }],
  ] as const) {
    menu(servers && [...servers], over);
    expect(item()).toBeNull();
    cleanup();
  }
  menu(FIVE);
  expect(item()?.textContent).toBe("MCP 2 of 5 need you");
});

it("lists those that need you first, each with what it needs, and asks how they do now", () => {
  const ask = menu(FIVE);
  open();
  expect(ask).toHaveBeenCalledWith({ type: "mcp-refresh" });
  const names = screen.getAllByRole("listitem").map((li) => li.querySelector(".kd-mcp-name")?.textContent);
  expect(names).toEqual(["sentry", "postgres", "playwright", "Linear", "figma"]);
  expect(rowOf("postgres").getByText("spawn uvx ENOENT")).toBeTruthy();
  expect(rowOf("playwright").getByText("3 tools")).toBeTruthy();
  expect(rowOf("figma").getByText("Off in shop-web")).toBeTruthy();
  fireEvent.click(rowOf("postgres").getByRole("button", { name: /Try again/ }));
  fireEvent.click(rowOf("sentry").getByRole("button", { name: /Sign in/ }));
  fireEvent.click(screen.getByRole("switch", { name: "Use playwright", checked: true }));
  fireEvent.click(screen.getByRole("switch", { name: "Use figma", checked: false }));
  expect(ask.mock.calls.slice(1).map(([msg]) => msg)).toEqual([
    { type: "mcp-retry", name: "postgres" },
    { type: "mcp-sign-in", name: "sentry" },
    { type: "mcp-turn", name: "playwright", on: false },
    { type: "mcp-turn", name: "figma", on: true },
  ]);
});

it("says in a server's row what it answered: a page to sign in on, or why it refused", () => {
  menu(FIVE, {}, { name: "sentry", page: "https://sentry.test/authorize" });
  open();
  expect(rowOf("sentry").getByText("Finish signing in in your browser")).toBeTruthy();
  // For when it didn't open by itself, or was closed.
  const link = rowOf("sentry").getByRole("link", { name: "Open the page" });
  expect(link.getAttribute("href")).toBe("https://sentry.test/authorize");
  cleanup();
  menu(FIVE, {}, { name: "playwright", error: "Couldn't write the file" });
  open();
  expect(rowOf("playwright").getByText("Couldn't write the file")).toBeTruthy();
});

it("turns to a server's tools, finds one of them, and goes back", async () => {
  menu(FIVE);
  open();
  fireEvent.click(rowOf("playwright").getByRole("button", { name: /playwright/ }));
  expect(screen.getByRole("dialog").textContent).toContain("3 tools · yours, in every folder");
  expect(rowOf("browser_click").getByText("Can change things")).toBeTruthy();
  expect(rowOf("browser_snapshot").getByText("Only reads")).toBeTruthy();
  const page = document.activeElement as HTMLElement;
  fireEvent.keyDown(page, { key: "/" });
  const find = screen.getByRole("searchbox", { name: "Find a tool" });
  expect(document.activeElement).toBe(find);
  fireEvent.change(find, { target: { value: "SNAP" } });
  expect(screen.getAllByRole("listitem").map((li) => li.querySelector("code")?.textContent)).toEqual([
    "browser_snapshot",
  ]);
  // ⌫ and the first Esc are the field's.
  fireEvent.keyDown(find, { key: "Backspace" });
  fireEvent.keyDown(find, { key: "Escape" });
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  fireEvent.keyDown(page, { key: "Backspace" });
  expect(rowOf("Linear").getByText("1 tool")).toBeTruthy();
});

it("tells how to add a server where there is none", () => {
  menu([]);
  open();
  expect(screen.getByRole("dialog").textContent).toContain("claude mcp add");
});

it("opens and closes with its key, whichever that is, but not under a sheet", async () => {
  menu(FIVE);
  fireEvent.keyDown(window, { key: "m", code: "KeyM", metaKey: true, shiftKey: true });
  expect(screen.getByRole("dialog")).toBeTruthy();
  fireEvent.keyDown(window, { key: "m", code: "KeyM", metaKey: true, shiftKey: true });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  bindKeys({ "session.mcp": "F2" });
  const sheet = document.body.appendChild(document.createElement("div"));
  sheet.setAttribute("role", "dialog");
  fireEvent.keyDown(window, { key: "F2" });
  expect(item()?.getAttribute("aria-expanded")).toBe("false");
  sheet.remove();
  fireEvent.keyDown(window, { key: "F2" });
  expect(item()?.getAttribute("aria-expanded")).toBe("true");
});

it("goes to the find field with its key, whichever that is, and leaves ⌘⌫ to the session", () => {
  bindKeys({ "mcp.find": "F3" });
  menu(FIVE);
  open();
  fireEvent.click(rowOf("playwright").getByRole("button", { name: /playwright/ }));
  const page = document.activeElement as HTMLElement;
  fireEvent.keyDown(page, { key: "Backspace", metaKey: true });
  fireEvent.keyDown(page, { key: "/" });
  expect(document.activeElement).toBe(page);
  fireEvent.keyDown(page, { key: "F3" });
  expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Find a tool" }));
});

// @vitest-environment jsdom
import { EMPTY_USAGE } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { AntigravityMcpMenu } from "../../../src/renderer/mcp/AntigravityMcpMenu.js";
import type { SessionSnapshot } from "../../../src/renderer/session/session-views.js";
import type { KeptServers } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const SHOP = "/Users/me/work/shop-web";
const OTHER = "/Users/me/work/other";

const SAMPLE: KeptServers = {
  servers: [
    { name: "playwright", scope: "user", folder: null, runs: "npx @playwright/mcp@latest" },
    { name: "postgres", scope: "project", folder: SHOP, runs: "npx postgres-mcp" },
    { name: "other-only", scope: "project", folder: OTHER, runs: "npx other-mcp" },
  ],
  problems: [],
  folder: { path: SHOP, name: "shop-web" },
};

function renderMenu(kept: KeptServers = SAMPLE, over: Partial<SessionSnapshot> = {}, onSettings = vi.fn()) {
  let current = kept;
  const bridge = {
    list: vi.fn(async () => current),
    add: vi.fn(async ({ text, scope, folder }) => {
      current = {
        ...current,
        servers: [...current.servers, { name: "linear", scope, folder: scope === "user" ? null : folder, runs: text }],
      };
      return current;
    }),
  };
  const session = {
    info: { id: "1", cwd: SHOP, state: "running", startedAt: 1, provider: "antigravity" },
    connected: true,
    unreachable: false,
    since: 1,
    ring: "idle",
    status: "Idle",
    usage: EMPTY_USAGE,
    approval: null,
    card: null,
    proposes: null,
    settings: null,
    projectSettings: null,
    starting: false,
    mcp: { servers: null, said: null },
    ...over,
  } as SessionSnapshot;
  render(<AntigravityMcpMenu mac session={session} bridge={bridge} onSettings={onSettings} />);
  return { bridge, onSettings };
}

describe("AntigravityMcpMenu", () => {
  it("shows only global and current-folder servers, and opens the configured popover", async () => {
    const { onSettings } = renderMenu();
    const trigger = await screen.findByRole("button", { name: "MCP 2" });
    fireEvent.click(trigger);

    expect(screen.getByText("configured")).toBeTruthy();
    expect(screen.getByText("playwright")).toBeTruthy();
    expect(screen.getByText("postgres")).toBeTruthy();
    expect(screen.queryByText("other-only")).toBeNull();
    expect(screen.getByText(/agy \/mcp/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Servers and plugins/ }));
    expect(onSettings).toHaveBeenCalledWith("Servers and plugins");
  });

  it("adds a server without offering local scope, then returns to the list", async () => {
    const { bridge } = renderMenu();
    fireEvent.click(await screen.findByRole("button", { name: "MCP 2" }));
    fireEvent.click(screen.getByRole("button", { name: /Add a server/ }));

    const input = screen.getByLabelText(/Paste its address/);
    fireEvent.change(input, { target: { value: "https://mcp.linear.app/mcp" } });
    expect(screen.getByText(/It gets what Antigravity sends it/)).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /Only shop-web/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "In .gemini/mcp.json" }));
    fireEvent.click(screen.getByRole("button", { name: /^Add linear/ }));

    await waitFor(() =>
      expect(bridge.add).toHaveBeenCalledWith({ text: "https://mcp.linear.app/mcp", scope: "project", folder: SHOP }),
    );
    expect(await screen.findByText("linear")).toBeTruthy();
  });

  it("hides on read-only, coordinator, and remote-server sessions", () => {
    renderMenu(SAMPLE, { settings: { readOnly: true } as SessionSnapshot["settings"] });
    expect(screen.queryByRole("button", { name: /^MCP/ })).toBeNull();
    cleanup();
    renderMenu(SAMPLE, { settings: { coordinator: true } as SessionSnapshot["settings"] });
    expect(screen.queryByRole("button", { name: /^MCP/ })).toBeNull();
  });
});

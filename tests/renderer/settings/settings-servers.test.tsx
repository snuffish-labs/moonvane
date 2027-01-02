// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { foundPlugins, plugins, servers } from "../../../src/renderer/example/settings-data.js";
import { Plugins } from "../../../src/renderer/settings/Plugins.js";
import { Servers } from "../../../src/renderer/settings/Servers.js";
import type { KeptPlugins, KeptServers } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const row = (name: string) => {
  const found = screen.getByText(name, { exact: true }).closest<HTMLElement>(".kd-settings-row");
  if (!found) throw new Error(`No row named ${name}`);
  return found;
};

async function showServers(kept: KeptServers = servers) {
  const bridge = {
    list: vi.fn(async () => kept),
    add: vi.fn(async () => kept),
    remove: vi.fn(async (gone: { name: string }) => ({
      ...kept,
      servers: kept.servers.filter((s) => s.name !== gone.name),
    })),
  };
  render(<Servers bridge={bridge} />);
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Add an MCP server" });
  return { bridge, field, paste: (value: string) => fireEvent.change(field, { target: { value } }) };
}

describe("the MCP servers in Settings", () => {
  it("lists each with what it runs and where it holds", async () => {
    await showServers();
    expect(row("playwright").textContent).toContain("npx @playwright/mcp@latest · every folder");
    expect(row("postgres").textContent).toContain("npx postgres-mcp · only shop-web");
  });

  it("says what a pasted one is before it adds it where you pick", async () => {
    const { bridge, field, paste } = await showServers();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Add/ }).disabled).toBe(true);
    paste("npx notes-mcp");
    expect(screen.getByText(/runs npx notes-mcp on this computer, as you\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Only shop-web" }));
    fireEvent.click(screen.getByRole("button", { name: /^Add notes/ }));
    await waitFor(() => expect(field.value).toBe(""));
    const folder = "/home/me/work/shop-web";
    expect(bridge.add).toHaveBeenCalledWith({ text: "npx notes-mcp", scope: "local", folder });
  });

  it("follows the line's own scope, and says who gets the keys in a shared one", async () => {
    const { paste } = await showServers();
    paste("claude mcp add -s project -e KEY=1 db npx db-mcp");
    expect(screen.getByRole("radio", { name: "Shared, in .mcp.json" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/Everyone who has the project gets the keys in it/)).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Every folder" }));
    expect(screen.queryByText(/gets the keys/)).toBeNull();
    for (const line of ["https://x.dev/mcp?apiKey=1", "https://me:1@x.dev/mcp", "npx db-mcp --api-key 1"]) {
      paste(line);
      fireEvent.click(screen.getByRole("radio", { name: "Shared, in .mcp.json" }));
      expect(screen.getByText(/gets the keys/), line).toBeTruthy();
    }
    paste("https://x.dev/mcp");
    fireEvent.click(screen.getByRole("radio", { name: "Shared, in .mcp.json" }));
    expect(screen.queryByText(/gets the keys/)).toBeNull();
  });

  it("keeps the text and says why when it can't be read or Claude Code refuses it", async () => {
    const { bridge, field, paste } = await showServers();
    paste("npx a && npx b");
    expect(screen.getByRole("alert").textContent).toContain("needs a terminal");
    bridge.add.mockRejectedValueOnce(new Error("MCP server a already exists in user config"));
    paste("npx a");
    fireEvent.click(screen.getByRole("button", { name: /^Add a/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("already exists");
    expect(field.value).toBe("npx a");
    fireEvent.click(screen.getByRole("radio", { name: "Only shop-web" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("forgets the place you picked with the server you picked it for", async () => {
    const { paste } = await showServers();
    const isPicked = (name: string) => screen.getByRole("radio", { name }).getAttribute("aria-checked") === "true";
    const share = () => fireEvent.click(screen.getByRole("radio", { name: "Shared, in .mcp.json" }));
    paste("npx a");
    share();
    paste("npx b");
    expect(isPicked("Every folder")).toBe(true);
    share();
    paste("");
    paste("claude mcp add -s local b npx b");
    expect(isPicked("Only shop-web")).toBe(true);
  });

  it("says that a server on this computer is here, and not on the web", async () => {
    const { paste } = await showServers();
    paste("http://127.0.0.1:3000/mcp");
    expect(screen.getByText(/on this computer, at 127\.0\.0\.1:3000/)).toBeTruthy();
    paste("https://localhost.example.com/mcp");
    expect(screen.getByText(/on the web/)).toBeTruthy();
  });

  it("removes one, or says on its row why not", async () => {
    const { bridge } = await showServers();
    bridge.remove.mockRejectedValueOnce(new Error("it is locked"));
    fireEvent.click(within(row("sentry")).getByRole("button"));
    expect((await within(row("sentry")).findByRole("alert")).textContent).toBe("it is locked");
    fireEvent.click(within(row("sentry")).getByRole("button"));
    await waitFor(() => expect(screen.queryByText("sentry", { exact: true })).toBeNull());
    expect(bridge.remove).toHaveBeenLastCalledWith({ name: "sentry", scope: "user", folder: null });
  });

  it("offers only every folder before there is a project, and names a file it can't read", async () => {
    const { paste } = await showServers({ servers: [], problems: ["/a/.mcp.json isn't valid JSON."], folder: null });
    expect(screen.getByText(/isn't valid JSON/)).toBeTruthy();
    expect(screen.getByText(/No MCP servers yet/)).toBeTruthy();
    paste("npx a");
    expect(screen.getAllByRole("radio")).toHaveLength(1);
  });

  it("reads them again when the window comes back from a terminal", async () => {
    const { bridge } = await showServers();
    bridge.list.mockResolvedValue({ ...servers, servers: [] });
    act(() => void window.dispatchEvent(new Event("focus")));
    expect(await screen.findByText(/No MCP servers yet/)).toBeTruthy();
  });

  it("renders Antigravity MCP servers with its own heading and .gemini/mcp.json scope", async () => {
    const kept: KeptServers = {
      servers: [
        { name: "playwright", scope: "user", folder: null, runs: "npx @playwright/mcp@latest" },
        { name: "postgres", scope: "project", folder: "/home/me/work/shop-web", runs: "npx postgres-mcp" },
      ],
      problems: [],
      folder: { path: "/home/me/work/shop-web", name: "shop-web" },
    };
    const bridge = {
      list: vi.fn(async () => kept),
      add: vi.fn(async () => kept),
      remove: vi.fn(async () => ({ ...kept, servers: [] })),
    };
    render(<Servers provider="antigravity" bridge={bridge} />);
    const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Add an Antigravity MCP server" });
    expect(screen.getByRole("heading", { name: "Antigravity MCP servers" })).toBeTruthy();
    expect(row("playwright").textContent).toContain("~/.gemini/config/mcp_config.json");
    expect(row("postgres").textContent).toContain("shared, in shop-web's .gemini/mcp.json");
    fireEvent.change(field, { target: { value: "https://mcp.linear.app/mcp" } });
    expect(screen.getByText(/It gets what Antigravity sends it/)).toBeTruthy();
    expect(screen.queryByRole("radio", { name: /Only shop-web/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Shared, in .gemini/mcp.json" }));
    fireEvent.click(screen.getByRole("button", { name: /^Add linear/ }));
    await waitFor(() =>
      expect(bridge.add).toHaveBeenCalledWith({
        text: "https://mcp.linear.app/mcp",
        scope: "project",
        folder: "/home/me/work/shop-web",
      }),
    );
  });
});

async function showPlugins(kept: KeptPlugins = plugins) {
  const bridge = {
    list: vi.fn(async () => kept),
    find: vi.fn(async (words: string) => foundPlugins.filter((p) => p.id.includes(words))),
    add: vi.fn(async () => kept),
    turn: vi.fn(async () => kept),
    remove: vi.fn(async () => kept),
    addMarketplace: vi.fn(async () => kept),
  };
  render(<Plugins bridge={bridge} />);
  const field = await screen.findByRole<HTMLInputElement>("textbox", { name: "Find a plugin or add a marketplace" });
  return { bridge, field, type: (value: string) => fireEvent.change(field, { target: { value } }) };
}

describe("the plugins in Settings", () => {
  it("lists each with what is in it, and how many more there are", async () => {
    await showPlugins();
    expect(row("commit-commands").textContent).toContain("3 commands · from claude-plugins-official · every folder");
    expect(row("typescript-lsp").textContent).toContain("only shop-web");
    expect(screen.getByText("142 in 2 marketplaces")).toBeTruthy();
  });

  it("turns one off and removes one, where it is", async () => {
    const { bridge } = await showPlugins();
    fireEvent.click(screen.getByRole("switch", { name: "Use commit-commands" }));
    expect(bridge.turn).toHaveBeenCalledWith(plugins.plugins[0], false);
    const remove = within(row("typescript-lsp")).getByRole<HTMLButtonElement>("button");
    await waitFor(() => expect(remove.disabled).toBe(false));
    fireEvent.click(remove);
    expect(bridge.remove).toHaveBeenCalledWith(plugins.plugins[2]);
  });

  it("finds others in place of yours, and adds one", async () => {
    const { bridge, type } = await showPlugins();
    type("review");
    const found = await screen.findByRole("button", { name: "Add: code-review" });
    expect(screen.queryByText("commit-commands", { exact: true })).toBeNull();
    expect(row("code-review").textContent).toContain("212,400 installs");
    bridge.add.mockRejectedValueOnce(new Error("Not found in marketplace"));
    fireEvent.click(found);
    expect((await within(row("code-review")).findByRole("alert")).textContent).toBe("Not found in marketplace");
    expect(bridge.add).toHaveBeenCalledWith("code-review@claude-plugins-official");
    type("zzz");
    expect(await screen.findByText("No other plugin has “zzz”.")).toBeTruthy();
  });

  it("adds a marketplace from its repository", async () => {
    const { bridge, field, type } = await showPlugins({ plugins: [], marketplaces: [], available: 0 });
    expect(screen.getByText("No marketplace yet")).toBeTruthy();
    type("acme/plugins");
    fireEvent.click(screen.getByRole("button", { name: /^Add marketplace/ }));
    await waitFor(() => expect(field.value).toBe(""));
    expect(bridge.addMarketplace).toHaveBeenCalledWith("acme/plugins");
    expect(bridge.find).not.toHaveBeenCalled();
  });

  it("offers to turn off one that comes with Claude Code, but not to remove it", async () => {
    const own = { id: "telemetry@builtin", scope: "user", folder: null, on: true, has: [] };
    await showPlugins({ plugins: [own], marketplaces: ["acme"], available: 0 });
    expect(row("telemetry").textContent).toContain("comes with Claude Code");
    expect(within(row("telemetry")).getByRole("switch")).toBeTruthy();
    expect(within(row("telemetry")).queryByRole("button")).toBeNull();
  });

  it("leaves what your organization set to them", async () => {
    const managed = { id: "a@acme", scope: "managed", folder: null, on: true, has: [] };
    await showPlugins({ plugins: [managed], marketplaces: ["acme"], available: 0 });
    expect(row("a").textContent).toContain("from your organization");
    expect(within(row("a")).queryByRole("switch")).toBeNull();
  });
});

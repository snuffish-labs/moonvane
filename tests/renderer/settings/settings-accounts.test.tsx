// @vitest-environment jsdom

import type { DevOpsState } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClaudeAccountState } from "../../../src/main/settings/claude-token.js";
import { Accounts } from "../../../src/renderer/settings/Accounts.js";
import type { ClaudeAccountBridge, DevOpsBridge } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const signedIn: DevOpsState = {
  state: "signed-in",
  via: "token",
  account: { id: "u-sam", name: "Sam Lind", email: "sam@x.se", organizations: ["infra", "shop"] },
  sync: null,
  stops: false,
};

const claudeSignedIn: ClaudeAccountState = {
  state: "signed-in",
  via: "keychain",
  account: { email: "sam@claude.example", organization: "Acme", subscriptionType: "max" },
};

function makeClaude(
  now: ClaudeAccountState = { state: "signed-out" },
  setToken: ClaudeAccountBridge["setToken"] = async () => claudeSignedIn,
  clearToken: ClaudeAccountBridge["clearToken"] = async () => ({ state: "signed-out" }),
) {
  return {
    account: vi.fn(async () => now),
    setToken: vi.fn(setToken),
    clearToken: vi.fn(clearToken),
  };
}

function devOps(
  now: DevOpsState,
  signIn: DevOpsBridge["signIn"] = async () => signedIn,
  claude: ReturnType<typeof makeClaude> = makeClaude(),
) {
  const bridge = { account: vi.fn(async () => now), signIn: vi.fn(signIn), signOut: vi.fn(async () => undefined) };
  render(<Accounts claude={claude} devOps={bridge} />);
  return bridge;
}

describe("Settings › Accounts · Claude", () => {
  it("saves a pasted setup-token, shows the verified account, and removes it", async () => {
    const claude = makeClaude({ state: "signed-out" });
    devOps({ state: "signed-out" }, undefined, claude);
    const field = await screen.findByLabelText("Subscription token");
    const save = screen.getByRole("button", { name: "Save token" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(field, { target: { value: "sk-ant-oat01-example-token-value" } });
    fireEvent.click(save);
    expect(await screen.findByText("sam@claude.example")).toBeTruthy();
    expect(claude.setToken).toHaveBeenCalledWith("sk-ant-oat01-example-token-value");
    expect(screen.getByText("Max · Acme, saved in your keychain")).toBeTruthy();
    expect(screen.queryByLabelText("Subscription token")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove token" }));
    expect(await screen.findByLabelText("Subscription token")).toBeTruthy();
    expect(claude.clearToken).toHaveBeenCalledTimes(1);
  });

  it("shows why a pasted token was refused and keeps the typed value", async () => {
    const claude = makeClaude({ state: "signed-out" }, () =>
      Promise.reject(new Error("Refusing to run: Claude Code would not use your subscription token.")),
    );
    devOps({ state: "signed-out" }, undefined, claude);
    const field = (await screen.findByLabelText("Subscription token")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "bad-token-value-1234567890" } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Refusing to run: Claude Code would not use your subscription token.",
    );
    expect(field.value).toBe("bad-token-value-1234567890");
  });

  it("shows fallback file status and lets the user save a token in the keychain instead", async () => {
    const claude = makeClaude({ ...claudeSignedIn, via: "file" });
    devOps({ state: "signed-out" }, undefined, claude);
    expect(await screen.findByText("Max · Acme, read from ~/.claude/settings.api-key.json")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove token" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save in keychain" }));
    const field = await screen.findByLabelText("Subscription token");
    fireEvent.change(field, { target: { value: "sk-ant-oat01-new-keychain-token" } });
    fireEvent.click(screen.getByRole("button", { name: "Save token" }));
    expect(await screen.findByText("Max · Acme, saved in your keychain")).toBeTruthy();
  });

  it("shows why a kept token failed, with Try again, Replace token and Remove token", async () => {
    const claude = makeClaude({ state: "error", via: "keychain", error: "Token expired" });
    devOps({ state: "signed-out" }, undefined, claude);
    expect(await screen.findByText("Can't sign in with your saved token")).toBeTruthy();
    expect(screen.getByText("Token expired")).toBeTruthy();
    claude.account.mockResolvedValue(claudeSignedIn);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("sam@claude.example")).toBeTruthy();
  });
});

describe("Settings › Accounts", () => {
  it("signs in with a token, then shows who it is and their organizations", async () => {
    const bridge = devOps({ state: "signed-out" });
    const field = await screen.findByLabelText("Personal access token");
    const signIn = screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement;
    fireEvent.change(field, { target: { value: "pat-123" } });
    expect(signIn.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "shop" } });
    fireEvent.click(signIn);
    expect(await screen.findByText("Sam Lind")).toBeTruthy();
    expect(bridge.signIn).toHaveBeenCalledWith({ kind: "token", token: "pat-123", organization: "shop" });
    expect(screen.getByText("sam@x.se, signed in with a personal access token")).toBeTruthy();
    expect(screen.getByText("infra")).toBeTruthy();
    expect(screen.getByText("shop")).toBeTruthy();
    expect(screen.queryByLabelText("Personal access token")).toBeNull();
  });

  it("signs in with the Azure CLI", async () => {
    const bridge = devOps({ state: "signed-out" }, async () => ({ ...signedIn, via: "cli" }));
    fireEvent.click(await screen.findByRole("button", { name: "Use the Azure CLI" }));
    expect(await screen.findByText("sam@x.se, signed in with the Azure CLI")).toBeTruthy();
    expect(bridge.signIn).toHaveBeenCalledWith({ kind: "cli" });
  });

  it("shows why a sign-in was refused, and keeps the token typed", async () => {
    devOps({ state: "signed-out" }, () => Promise.reject(new Error("Azure DevOps refused the sign-in.")));
    const field = (await screen.findByLabelText("Personal access token")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "wrong" } });
    fireEvent.change(screen.getByLabelText("Organization"), { target: { value: "shop" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Azure DevOps refused the sign-in.");
    expect(field.value).toBe("wrong");
  });

  it("says when a token for all accessible organizations stops, and only for one", async () => {
    devOps({ ...signedIn, stops: true });
    expect(await screen.findByText("This token stops working on 27 January 2027")).toBeTruthy();
    cleanup();
    devOps(signedIn);
    await screen.findByText("Sam Lind");
    expect(screen.queryByText("This token stops working on 27 January 2027")).toBeNull();
  });

  it("signs out", async () => {
    const bridge = devOps(signedIn);
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Personal access token")).toBeTruthy();
    expect(bridge.signOut).toHaveBeenCalled();
  });

  it("says why a kept sign-in no longer works, with Try again and Sign out", async () => {
    const bridge = devOps({ state: "error", via: "cli", error: "Run az login, then try again." });
    expect(await screen.findByText("Can't sign in with the Azure CLI")).toBeTruthy();
    expect(screen.getByText("Run az login, then try again.")).toBeTruthy();
    bridge.account.mockResolvedValue(signedIn);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Sam Lind")).toBeTruthy();
  });

  it("says how the last sync of pull requests went, organization failures included", async () => {
    devOps({
      ...signedIn,
      sync: { at: "2026-12-16T07:40:00Z", pulls: 12, failures: [{ organization: "infra", error: "refused" }] },
    } as DevOpsState);
    expect(
      await screen.findByText(/^12 open pull requests where you review or are the author\. Synced at/),
    ).toBeTruthy();
    expect(screen.getByText("infra: refused")).toBeTruthy();
  });

  it("says why a sync couldn't run", async () => {
    devOps({ ...signedIn, sync: { error: "Run az login, then try again." } } as DevOpsState);
    expect(await screen.findByText("Run az login, then try again.")).toBeTruthy();
  });
});

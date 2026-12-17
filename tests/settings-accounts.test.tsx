// @vitest-environment jsdom

import type { DevOpsState } from "@kladler/azure-devops/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DevOpsBridge } from "../src/ipc.js";
import { Accounts } from "../src/renderer/settings/Accounts.js";

afterEach(cleanup);

const signedIn: DevOpsState = {
  state: "signed-in",
  via: "token",
  account: { id: "u-sam", name: "Sam Lind", email: "sam@x.se", organizations: ["infra", "shop"] },
  sync: null,
};

function devOps(now: DevOpsState, signIn: DevOpsBridge["signIn"] = async () => signedIn) {
  const bridge = { account: vi.fn(async () => now), signIn: vi.fn(signIn), signOut: vi.fn(async () => undefined) };
  render(<Accounts devOps={bridge} />);
  return bridge;
}

describe("Settings › Accounts", () => {
  it("signs in with a token, then shows who it is and their organizations", async () => {
    const bridge = devOps({ state: "signed-out" });
    const field = await screen.findByLabelText("Personal access token");
    const signIn = screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement;
    expect(signIn.disabled).toBe(true);
    fireEvent.change(field, { target: { value: "pat-123" } });
    fireEvent.click(signIn);
    expect(await screen.findByText("Sam Lind")).toBeTruthy();
    expect(bridge.signIn).toHaveBeenCalledWith({ kind: "token", token: "pat-123" });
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
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Azure DevOps refused the sign-in.");
    expect(field.value).toBe("wrong");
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

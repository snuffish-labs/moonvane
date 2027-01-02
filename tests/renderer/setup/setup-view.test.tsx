// @vitest-environment jsdom

import type { DevOpsState } from "@moonvane/azure-devops/protocol";
import type { ProviderId } from "@moonvane/core/protocol";
import type { GitHubState } from "@moonvane/github/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClaudeAccountState } from "../../../src/main/settings/claude-token.js";
import type { SetupTools } from "../../../src/main/setup/tools.js";
import { SetupView } from "../../../src/renderer/setup/SetupView.js";
import type { ProviderStatus } from "../../../src/shared/ipc.js";
import "../../helpers/setup-ui-sdk.js";

const CLAUDE: ClaudeAccountState = {
  state: "signed-in",
  via: "keychain",
  account: { email: "sam@claude.example", organization: "Acme", subscriptionType: "max" },
};
const AZURE: DevOpsState = {
  ...{ state: "signed-in", via: "cli", sync: null, stops: false, rights: null },
  account: { id: "u-sam", name: "Sam Lind", email: "sam@x.example", organizations: ["shop"] },
};
const GITHUB: GitHubState = {
  state: "on",
  read: {
    account: { id: 7, login: "sam-l", name: "Sam Lind" },
    at: new Date().toISOString(),
    pulls: {},
    ...{ open: [], issues: [], missing: [], missingIssues: [] },
    ...{ discussions: [], missingDiscussions: [], builds: [], missingBuilds: [] },
  },
  error: null,
};
const ALL: SetupTools = { claude: "/home/sam/.local/bin/claude", gh: "gh", az: "az" };
const AGY_SIGNED_IN: ProviderStatus = {
  id: "antigravity",
  name: "Antigravity",
  installed: true,
  signedIn: true,
  version: "0.4.2",
};

let toolsNow: SetupTools;
let providersNow: ProviderStatus[];
let tellGitHub: (state: GitHubState) => void;
const account = vi.fn<() => Promise<ClaudeAccountState>>();
const setToken = vi.fn<(token: string) => Promise<ClaudeAccountState>>();
const setSetting = vi.fn<(key: string, value: string | null) => Promise<void>>();
const signIn = vi.fn<(tool: string) => Promise<void>>();
const use = vi.fn<() => Promise<void>>();
const onDone = vi.fn();

/** The guided start on a computer with these tools and sign-ins. */
async function open(
  now: {
    tools?: SetupTools;
    claude?: ClaudeAccountState;
    azure?: DevOpsState;
    github?: GitHubState;
    providers?: ProviderStatus[];
    defaultProvider?: ProviderId;
  } = {},
) {
  toolsNow = now.tools ?? ALL;
  providersNow = now.providers ?? [
    { id: "antigravity", name: "Antigravity", installed: false, signedIn: false, error: "not installed" },
  ];
  if (!account.getMockImplementation()) account.mockResolvedValue(now.claude ?? { state: "signed-out" });
  const refused = () => Promise.reject(new Error("not asked here"));
  vi.stubGlobal("moonvane", {
    setup: { tools: async () => toolsNow, signIn },
    providers: { status: async () => providersNow },
    settings: {
      onChange: (fn: (settings: object) => void) => {
        fn({ trackedRepositories: {}, team: null, defaultProvider: now.defaultProvider ?? "claude" });
        return () => undefined;
      },
      set: setSetting,
      claude: { account: () => account(), setToken },
      devOps: { account: async () => now.azure ?? { state: "signed-out" }, signIn: refused, teams: refused },
      gitHub: {
        onChange: (fn: typeof tellGitHub) => {
          tellGitHub = fn;
          fn(now.github ?? { state: "off" });
          return () => undefined;
        },
        use,
        repositories: async () => ({ repositories: [], hidden: false }),
      },
      follow: refused,
    },
  });
  render(<SetupView mac onDone={onDone} />);
  await screen.findByText(/ound on this computer/);
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string) => screen.findByRole("heading", { name });

beforeEach(() => {
  for (const fn of [account, setToken, setSetting, signIn, use, onDone]) fn.mockReset();
  setSetting.mockResolvedValue();
  signIn.mockResolvedValue();
  use.mockResolvedValue();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the guided start", () => {
  it("goes from the welcome over a pasted token and two skipped steps to the first session", async () => {
    setToken.mockResolvedValue(CLAUDE);
    await open();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Set up MoonVane/ }));
    press(/Set up MoonVane/);
    await heading("Sign in to Claude");
    fireEvent.change(screen.getByLabelText("2. Paste it here"), { target: { value: "sk-ant-oat01-example" } });
    press(/Sign in/);
    expect(await screen.findByText("sam@claude.example · Max")).toBeTruthy();
    expect(setToken).toHaveBeenCalledWith("sk-ant-oat01-example");
    press(/Next/);
    await heading("Connect GitHub");
    press("Skip GitHub");
    await heading("Connect Azure DevOps");
    press("Skip Azure DevOps");
    await heading("You're ready");
    expect(screen.getAllByText("Skipped. Connect it any time in Settings › Accounts.")).toHaveLength(2);
    press(/Start your first session/);
    expect(onDone).toHaveBeenCalledWith("home");
  });

  it("keeps a refused token in its field and says why", async () => {
    setToken.mockRejectedValue(new Error("Claude didn't take that token."));
    await open();
    press(/Set up MoonVane/);
    const field = screen.getByLabelText("2. Paste it here") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "wrong" } });
    press(/Sign in/);
    expect((await screen.findByRole("alert")).textContent).toBe("Claude didn't take that token.");
    expect(field.value).toBe("wrong");
    expect(screen.queryByRole("button", { name: /Next/ })).toBeNull();
  });

  it("goes past what is signed in already, and to the Tour from the end", async () => {
    await open({ claude: CLAUDE, github: GITHUB, azure: AZURE });
    await screen.findByText("sam-l · 0 repositories tracked");
    await screen.findByText("Sam Lind");
    press(/Set up MoonVane/);
    await heading("You're ready");
    press("Take the tour");
    expect(onDone).toHaveBeenCalledWith("tour");
  });

  it("offers to install Claude Code, and finds it when the user comes back", async () => {
    await open({ tools: { claude: null, gh: null, az: null } });
    press(/Set up MoonVane/);
    expect(await screen.findByText("MoonVane can't find Claude Code on this computer.")).toBeTruthy();
    expect(screen.queryByLabelText("2. Paste it here")).toBeNull();
    toolsNow = ALL;
    fireEvent.focus(window);
    expect(await screen.findByText("/home/sam/.local/bin/claude")).toBeTruthy();
    expect(screen.getByLabelText("2. Paste it here")).toBeTruthy();
  });

  it("opens a terminal by the tool's name, and says why it can't", async () => {
    signIn.mockRejectedValue(new Error("MoonVane can't find a terminal to open."));
    await open();
    press(/Set up MoonVane/);
    press("Open in Terminal");
    expect(await screen.findByText("MoonVane can't find a terminal to open.")).toBeTruthy();
    expect(signIn).toHaveBeenCalledWith("claude");
  });

  it("leaves from the welcome and from the Claude step", async () => {
    await open();
    press("Skip setup");
    press(/Set up MoonVane/);
    press("Skip setup");
    expect(onDone.mock.calls).toEqual([["back"], ["back"]]);
  });

  it("asks before it uses the GitHub CLI, shows why GitHub can't be read, and then who is signed in", async () => {
    await open({ claude: CLAUDE });
    await screen.findByText("sam@claude.example · Max");
    press(/Set up MoonVane/);
    await heading("Connect GitHub");
    expect(use).not.toHaveBeenCalled();
    press("Connect GitHub");
    await waitFor(() => expect(use).toHaveBeenCalledOnce());
    act(() => tellGitHub({ state: "on", read: null, error: "The GitHub CLI isn't signed in." }));
    expect(screen.getByText("The GitHub CLI isn't signed in.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
    act(() => tellGitHub(GITHUB));
    expect(screen.getByText("Signed in with the GitHub CLI")).toBeTruthy();
    press(/Next/);
    await heading("Connect Azure DevOps");
  });

  it("checks a token that was there only once Claude Code is", async () => {
    await open({ tools: { ...ALL, claude: null }, claude: CLAUDE });
    press(/Set up MoonVane/);
    await screen.findByText("MoonVane can't find Claude Code on this computer.");
    expect(account).not.toHaveBeenCalled();
    toolsNow = ALL;
    press("Check again");
    // It works, so there is nothing left to do in the step.
    await heading("Connect GitHub");
  });

  it("passes over a step whose sign-in is answered after it opened", async () => {
    let answer: (now: ClaudeAccountState) => void = () => undefined;
    account.mockReturnValue(new Promise((done) => (answer = done)));
    await open();
    press(/Set up MoonVane/);
    await heading("Sign in to Claude");
    act(() => answer(CLAUDE));
    await heading("Connect GitHub");
  });

  it("keeps a new token's sign-in when the check of the old one fails later", async () => {
    let fail: (why: Error) => void = () => undefined;
    account.mockReturnValue(new Promise((_, no) => (fail = no)));
    setToken.mockResolvedValue(CLAUDE);
    await open();
    press(/Set up MoonVane/);
    fireEvent.change(await screen.findByLabelText("2. Paste it here"), { target: { value: "sk-ant-oat01-new" } });
    press(/Sign in/);
    await heading("Connect GitHub");
    await act(async () => fail(new Error("expired")));
    press("Back");
    expect(screen.getByText("sam@claude.example · Max")).toBeTruthy();
  });

  it("says what Copy did after no terminal could be opened", async () => {
    signIn.mockRejectedValue(new Error("MoonVane can't find a terminal to open."));
    vi.stubGlobal("navigator", { clipboard: { writeText: async () => undefined } });
    await open();
    press(/Set up MoonVane/);
    press("Open in Terminal");
    await screen.findByText("MoonVane can't find a terminal to open.");
    press("Copy");
    expect(await screen.findByText("Copied. Paste it in a terminal.")).toBeTruthy();
    expect(screen.queryByText("MoonVane can't find a terminal to open.")).toBeNull();
  });

  it("says that a token works where there is no Azure CLI, and what doesn't work yet at the end", async () => {
    await open({
      ...{ tools: { ...ALL, az: null }, claude: CLAUDE, github: GITHUB },
      azure: { state: "error", via: "token", error: "Azure DevOps refused the token." },
    });
    await screen.findByText("sam@claude.example · Max");
    press(/Set up MoonVane/);
    expect(await screen.findByText("No Azure CLI on this computer")).toBeTruthy();
    press("Skip Azure DevOps");
    expect(screen.getByText("Doesn't work yet. Connect it any time in Settings › Accounts.")).toBeTruthy();
  });

  it("lets a signed-in Antigravity user pick Antigravity as default provider and proceed without Claude", async () => {
    await open({ tools: { claude: null, gh: null, az: null }, providers: [AGY_SIGNED_IN] });
    expect(await screen.findByText("Signed in · 0.4.2")).toBeTruthy();
    press(/Set up MoonVane/);
    await heading("Sign in to Claude");
    expect(screen.queryByRole("button", { name: /Next/ })).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Antigravity" }));
    await heading("Connect Antigravity");
    expect(setSetting).toHaveBeenCalledWith("defaultProvider", "antigravity");
    expect(await screen.findByText("Signed in · 0.4.2")).toBeTruthy();

    press(/Next/);
    await heading("Connect GitHub");
    press("Skip GitHub");
    await heading("Connect Azure DevOps");
    press("Skip Azure DevOps");
    await heading("You're ready");
    expect(screen.getByText("Pick a folder and tell Antigravity what to work on.")).toBeTruthy();
    press(/Start your first session/);
    expect(onDone).toHaveBeenCalledWith("home");
  });

  it("shows agy auth login guidance when Antigravity is signed out and refreshes on Check again", async () => {
    await open({
      tools: { claude: null, gh: null, az: null },
      providers: [
        {
          id: "antigravity",
          name: "Antigravity",
          installed: true,
          signedIn: false,
          version: "0.4.2",
          error: "Run `agy auth login` in a terminal to sign in.",
        },
      ],
    });
    press(/Set up MoonVane/);
    fireEvent.click(screen.getByRole("radio", { name: "Antigravity" }));
    await heading("Connect Antigravity");
    expect(await screen.findByText("agy auth login")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Next/ })).toBeNull();

    providersNow = [AGY_SIGNED_IN];
    press("Check again");
    expect(await screen.findByText("Signed in · 0.4.2")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Next/ })).toBeTruthy();
  });

  it("skips the first step when defaultProvider is already antigravity and agy is signed in", async () => {
    await open({
      tools: { claude: null, gh: "gh", az: "az" },
      defaultProvider: "antigravity",
      providers: [AGY_SIGNED_IN],
    });
    await screen.findByText("Signed in · 0.4.2");
    press(/Set up MoonVane/);
    await heading("Connect GitHub");
  });
});

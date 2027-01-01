// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import type { ContextParts } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlanStrip } from "../../../src/renderer/chat/PlanStrip.js";
import type { WayOut } from "../../../src/shared/landing.js";

afterEach(cleanup);

const PARTS: ContextParts = {
  loaded: [
    { id: "system_prompt", name: "System prompt", tokens: 3200, about: null },
    { id: "system_tools", name: "System tools", tokens: 11_900, about: null },
    { id: "skills", name: "Skills", tokens: 5200, about: "42" },
  ],
  conversation: {
    ...{ tokens: 46_700, claude: 10_000, yours: 240, results: 31_000 },
    tools: [
      { name: "Bash", tokens: 6800 },
      { name: "Read", tokens: 14_200 },
      { name: "Grep", tokens: 3100 },
      { name: "mcp__github__get_file", tokens: 5000 },
      { name: "Glob", tokens: 1900 },
      { name: "Write", tokens: 0 },
    ],
  },
};
const SESSION = { live: true, onCompact: vi.fn(), onReadAgain: vi.fn() };
const meterOf = () => screen.getByRole("button", { name: /^Context / });
const barOf = () => meterOf().querySelector(".kd-context-bar");
const NO_PULL = {
  ...{ pull: null, onOpenPull: () => undefined, opened: null, onGoToPull: () => undefined },
  ...{ onItsWay: null, onLanding: () => undefined },
  ...{ merged: null, onArchive: () => undefined },
};

describe("PlanStrip", () => {
  it("shows the session's context in thousands and percent, with a tick where it compacts", () => {
    render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={null}
        pane
        onPane={vi.fn()}
        context={{ tokens: 612_400, max: 1_000_000, percent: 61.2, autoCompact: 800_000, parts: PARTS }}
      />,
    );
    expect(screen.getByRole("region", { name: "Plan" }).textContent).toBe("Context 612k · 61%");
    expect(meterOf().getAttribute("title")).toBe("Claude Code compacts at 80%");
    expect(barOf()?.querySelector<HTMLElement>(".kd-context-tick")?.style.left).toBe("80%");
  });

  it("turns the meter peach in a plan session at Settings' Suggest a handoff at, not below it", () => {
    const strip = (percent: number) =>
      render(
        <PlanStrip
          {...NO_PULL}
          covered={false}
          {...SESSION}
          warnAt={60}
          plan={null}
          pane
          onPane={vi.fn()}
          context={{ tokens: percent * 10_000, max: 1_000_000, percent, autoCompact: null, parts: PARTS }}
        />,
      );
    strip(59.4);
    expect(barOf()?.hasAttribute("data-past")).toBe(false);
    cleanup();
    strip(60);
    expect(barOf()?.hasAttribute("data-past")).toBe(true);
    expect(meterOf().getAttribute("title")).toBe("Past 60%, a good time to hand off");
  });

  it("has no tick when Claude Code won't compact on its own", () => {
    render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={null}
        pane
        onPane={vi.fn()}
        context={{ tokens: 41_000, max: 200_000, percent: 20.5, autoCompact: null, parts: PARTS }}
      />,
    );
    expect(screen.getByRole("region", { name: "Plan" }).textContent).toBe("Context 41k · 21%");
    expect(meterOf().hasAttribute("title")).toBe(false);
    expect(barOf()?.querySelector(".kd-context-tick")).toBeNull();
  });

  it("shows no meter before the session has read its context", () => {
    render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={null}
        context={null}
        pane
        onPane={vi.fn()}
      />,
    );
    expect(screen.getByRole("region", { name: "Plan" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Context / })).toBeNull();
  });

  it("says where the session is in its plan, with a ring per phase and this session's marked", () => {
    const plan = {
      file: "docs/plan.md",
      path: "/Users/me/work/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Map the cart", done: true },
        { number: 2, name: "Payment service", done: false },
        { number: 3, name: "Checkout UI", done: false },
      ],
      current: 2,
      handoffs: [],
      error: null,
    };
    const { container } = render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={plan}
        context={null}
        pane
        onPane={vi.fn()}
      />,
    );
    const button = screen.getByRole("button", { name: "Checkout rewrite Phase 2/3 · Payment service" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    const rings = [...container.querySelectorAll(".kd-plan-ring")];
    expect(rings.map((r) => r.querySelector("svg")?.getAttribute("data-state"))).toEqual(["done", "idle", "idle"]);
    expect(rings.map((r) => r.hasAttribute("data-current"))).toEqual([false, true, false]);
  });

  it("has no rings for a plan too long for them, and still says which phase it is on", () => {
    const phases = Array.from({ length: 13 }, (_, i) => ({ number: i + 1, name: `Part ${i + 1}`, done: i < 11 }));
    const plan = { file: "plan.md", path: "/plan.md", title: "Long", phases, current: 12, handoffs: [], error: null };
    const { container } = render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={plan}
        context={null}
        pane
        onPane={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Long Phase 12/13 · Part 12" })).toBeTruthy();
    expect(container.querySelector(".kd-ring")).toBeNull();
  });

  it("says why the plan file can't be read, keeping what it read last", () => {
    const plan = {
      file: "plan.md",
      path: "/Users/me/work/shop-web/plan.md",
      title: null,
      phases: [{ number: 1, name: "Map the cart", done: false }],
      current: 1,
      handoffs: [],
      error: "The plan has no phases: no heading has checkboxes under it",
    };
    render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={plan}
        context={null}
        pane
        onPane={vi.fn()}
      />,
    );
    expect(screen.getByText(/^Can't read the plan: The plan has no phases/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "plan.md Phase 1/1 · Map the cart" })).toBeTruthy();
  });

  it("shows or hides the Plan pane from the plan's button", () => {
    const onPane = vi.fn();
    const plan = {
      file: "docs/plan.md",
      path: "/Users/me/work/shop-web/docs/plan.md",
      title: null,
      phases: [],
      current: 1,
      handoffs: [],
      error: null,
    };
    render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={plan}
        context={null}
        pane={false}
        onPane={onPane}
      />,
    );
    const button = screen.getByRole("button", { name: "docs/plan.md Phase 1" });
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(onPane).toHaveBeenCalledTimes(1);
  });

  it("shows a calm badge when the phase handoff is held for a queued user message", () => {
    const plan = {
      file: "docs/plan.md",
      path: "/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Payment API", done: true },
        { number: 2, name: "Checkout screens", done: true },
      ],
      current: 2,
      handoffs: [],
      error: null,
      holdingHandoff: "queued" as const,
    };
    render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={plan}
        context={null}
        pane={false}
        onPane={vi.fn()}
      />,
    );
    expect(screen.getByText("Handoff waits for queued message")).toBeTruthy();
  });

  it("shows Paused before compact when the session is paused in PreCompact (PL12)", () => {
    const plan = {
      file: "docs/plan.md",
      path: "/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: [
        { number: 1, name: "Payment API", done: true },
        { number: 2, name: "Checkout screens", done: false },
      ],
      current: 2,
      handoffs: [],
      error: null,
    };
    render(
      <PlanStrip
        {...NO_PULL}
        covered={false}
        {...SESSION}
        warnAt={null}
        plan={plan}
        context={null}
        pane={false}
        onPane={vi.fn()}
        pausedCompact
      />,
    );
    expect(screen.getByRole("status").textContent).toBe("Paused before compact");
  });

  const pull = {
    ...{ host: "azure" as const, repository: "billing", title: "Fix rounding", description: "" },
    ...{ source: "fix/rounding", target: "main", commits: 2 },
  };

  it("names a pushed branch without a pull request beside Open PR, and only the branch in a plan", () => {
    const onOpenPull = vi.fn();
    const plan = {
      ...{ file: "docs/plan.md", path: "/shop-web/docs/plan.md", title: "Checkout rewrite", current: 1 },
      phases: [{ number: 1, name: "Payment API", done: false }],
      ...{ handoffs: [], error: null },
    };
    const strip = (commits: number, inPlan: boolean) => (
      <PlanStrip
        {...{ covered: false, warnAt: null, context: null, pane: false, onPane: vi.fn() }}
        {...SESSION}
        {...NO_PULL}
        onOpenPull={onOpenPull}
        plan={inPlan ? plan : null}
        pull={{ ...pull, commits }}
      />
    );
    const { rerender } = render(strip(2, false));
    const words = () => screen.getByText("fix/rounding").parentElement;
    expect(words()?.textContent).toBe("fix/rounding into main · 2 commits pushed");
    fireEvent.click(screen.getByRole("button", { name: "Open PR" }));
    expect(onOpenPull).toHaveBeenCalledOnce();
    rerender(strip(1, true));
    expect(words()?.textContent).toBe("fix/rounding");
    expect(words()?.title).toBe("fix/rounding into main · 1 commit pushed");
    expect(screen.getByRole("button", { name: "Open PR" })).toBeTruthy();
  });

  it("says how your pull request is doing beside Go to PR, and only the last of it in a plan", () => {
    const onGoToPull = vi.fn();
    const plan = {
      ...{ file: "docs/plan.md", path: "/shop-web/docs/plan.md", title: "Checkout rewrite", current: 1 },
      phases: [{ number: 1, name: "Payment API", done: false }],
      ...{ handoffs: [], error: null },
    };
    type Opened = ComponentProps<typeof PlanStrip>["opened"];
    const words = (opened: Opened, inPlan = false) => {
      cleanup();
      render(
        <PlanStrip
          {...{ covered: false, warnAt: null, context: null, pane: false, onPane: vi.fn() }}
          {...SESSION}
          {...NO_PULL}
          onGoToPull={onGoToPull}
          plan={inPlan ? plan : null}
          opened={opened}
        />,
      );
      const line = screen.getByRole("button", { name: "Go to PR" }).parentElement;
      return [...(line?.querySelectorAll(":scope > b, :scope > span") ?? [])].map((e) => e.textContent);
    };
    expect(words({ key: "contoso/r/482", number: "!482", draft: true, build: "running", last: null })).toEqual([
      "!482",
      "Draft",
      "Build running",
    ]);
    const commented: Opened = {
      ...{ key: "contoso/r/482", number: "!482", draft: true, build: "passed" },
      last: { text: "2 comments to answer", state: "waiting" },
    };
    expect(words(commented)).toEqual(["!482", "Draft", "Build passed", "2 comments to answer"]);
    fireEvent.click(screen.getByRole("button", { name: "Go to PR" }));
    expect(onGoToPull).toHaveBeenCalledExactlyOnceWith("contoso/r/482");
    expect(words(commented, true)).toEqual(["!482", "2 comments to answer"]);
    expect(words({ key: "contoso/r/482", number: "!482", draft: true, build: "failed", last: null }, true)).toEqual([
      "!482",
      "Build failed",
    ]);
  });

  it("says that the pull request was merged, into which branch and when, with Archive", () => {
    const onArchive = vi.fn();
    const plan = {
      file: "plan.md",
      path: "/plan.md",
      title: "Checkout",
      phases: [],
      current: 0,
      handoffs: [],
      error: null,
    };
    const words = (inPlan = false) => {
      cleanup();
      const merged = { number: "!482", target: "main", ago: "4 min ago" };
      const at = { plan: inPlan ? plan : null, warnAt: null, context: undefined, pane: false, onPane: vi.fn() };
      render(<PlanStrip {...NO_PULL} {...SESSION} {...at} covered={false} {...{ merged, onArchive }} />);
      const line = screen.getByRole("button", { name: /^Archive/ }).parentElement;
      return [...(line?.querySelectorAll(":scope > b, :scope > span") ?? [])].map((e) => e.textContent);
    };
    expect(words(true)).toEqual(["!482", "Merged"]);
    expect(words()).toEqual(["!482", "Merged", "into main 4 min ago"]);
    fireEvent.click(screen.getByRole("button", { name: /^Archive/ }));
    expect(onArchive).toHaveBeenCalledOnce();
  });
});

describe("The strip over a coordinator's session", () => {
  const onLanding = vi.fn();
  const way: WayOut = { next: null, others: 0, opens: true };
  const words = (out: Partial<WayOut>, commits = 0, plan: ComponentProps<typeof PlanStrip>["plan"] = null) => {
    cleanup();
    render(
      <PlanStrip
        {...{
          covered: false,
          warnAt: null,
          context: null,
          pane: false,
          onPane: vi.fn(),
          plan,
          ...SESSION,
          ...NO_PULL,
        }}
        {...{ onLanding, onItsWay: { out: { ...way, ...out }, branch: "lanes/export", commits } }}
      />,
    );
    const line = screen.getByRole("button", { name: "Open Landing" }).parentElement;
    return [...(line?.querySelectorAll(":scope > span") ?? [])].map((e) => e.textContent).join(" ");
  };

  it("says where its work is on its way out, and leads to Landing", () => {
    expect(words({ next: "push", others: 3 }, 5)).toBe(
      "lanes/export · 5 commits not pushed · goes out from Landing with 3 others",
    );
    expect(words({ next: "push", others: 1 }, 1)).toBe(
      "lanes/export · 1 commit not pushed · goes out from Landing with 1 other",
    );
    expect(words({ next: "push" }, 2)).toBe("lanes/export · 2 commits not pushed · goes out from Landing");
    expect(words({ next: "open" })).toBe("lanes/export · pushed · its pull request is opened on Landing");
    expect(words({ next: "open", opens: false, signIn: "GitHub" })).toBe(
      "lanes/export · pushed · sign in to GitHub on Landing to open its pull request",
    );
    fireEvent.click(screen.getByRole("button", { name: "Open Landing" }));
    expect(onLanding).toHaveBeenCalledOnce();
  });

  it("says what stopped it, and names the repository you don't track", () => {
    const failed = "GitHub didn't answer within 30 seconds.";
    expect(words({ next: "open", failed })).toBe("lanes/export no pull request GitHub didn't answer within 30 seconds");
    expect(words({ next: "push", failed: "The remote hung up" }, 2)).toBe("lanes/export not pushed The remote hung up");
    const key = { organization: "shop", repositoryId: "501", id: 520 };
    expect(words({ pull: { key, draft: true, untracked: "shop/web" } })).toBe(
      "#520 · track shop/web on Landing to follow it here",
    );
  });

  it("is only the branch and the button in a plan", () => {
    const plan = {
      ...{ file: "docs/plan.md", path: "/shop-web/docs/plan.md", title: "Checkout rewrite", current: 1 },
      phases: [{ number: 1, name: "Payment API", done: false }],
      ...{ handoffs: [], error: null },
    };
    expect(words({ next: "open" }, 0, plan)).toBe("lanes/export");
  });
});

describe("What fills the context", () => {
  const strip = (
    over: Partial<Parameters<typeof PlanStrip>[0]> = {},
    parts: ContextParts | { error: string } = PARTS,
  ) =>
    render(
      <PlanStrip
        {...NO_PULL}
        {...{ covered: false, warnAt: null, plan: null, pane: false, onPane: vi.fn(), ...SESSION }}
        context={{ tokens: 67_000, max: 1_000_000, percent: 6.7, autoCompact: 967_000, parts }}
        {...over}
      />,
    );
  const rows = () => screen.getAllByRole("listitem").map((r) => r.textContent);

  it("opens from the meter: the conversation with what each tool gave back, then what is loaded, largest first", async () => {
    strip();
    fireEvent.click(meterOf());
    expect(await screen.findByText("About 900k left before Claude Code compacts.")).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual([
      "The conversation 46.7k",
      "Loaded before you write 20.3k",
    ]);
    expect(rows()).toEqual([
      "What tools gave back31.0k",
      ...["Read14.2k", "Bash6.8k", "get_file5.0k", "2 others5.0k"],
      ...["Claude's replies and tool calls10.0k", "Everything else5.5k", "Your messages240"],
      ...["Built-in tools11.9k", "Skills · 425.2k", "System prompt3.2k"],
    ]);
  });

  it("names the server where two servers' tools are called the same", async () => {
    const tools = ["mcp__github__search", "mcp__linear__search", "Read"].map((name, i) => ({
      name,
      tokens: 3000 - i * 1000,
    }));
    strip({}, { ...PARTS, conversation: { ...PARTS.conversation, tools } });
    fireEvent.click(meterOf());
    await screen.findByText("Shares are estimates");
    expect(rows().slice(1, 4)).toEqual(["search · github3.0k", "search · linear2.0k", "Read1.0k"]);
  });

  it("says only what is left when Claude Code doesn't say where it compacts", async () => {
    strip({ context: { tokens: 67_000, max: 1_000_000, percent: 6.7, autoCompact: null, parts: PARTS } });
    fireEvent.click(meterOf());
    expect(await screen.findByText("About 933k left.")).toBeTruthy();
  });

  it("compacts from there and closes, and can't while the session isn't running", async () => {
    const onCompact = vi.fn();
    strip({ onCompact });
    fireEvent.click(meterOf());
    fireEvent.click(await screen.findByRole("button", { name: "Compact context" }));
    expect(onCompact).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText("What fills the context")).toBeNull());
    cleanup();
    strip({ live: false });
    fireEvent.click(meterOf());
    expect((await screen.findByRole("button", { name: "Compact context" })).hasAttribute("disabled")).toBe(true);
  });

  it("offers no Compact before there is a conversation, and shows only what is there", async () => {
    const conversation = { tokens: 2400, claude: 0, yours: 0, results: 0, tools: [] };
    strip({}, { ...PARTS, conversation });
    fireEvent.click(meterOf());
    expect(await screen.findByText("Shares are estimates")).toBeTruthy();
    expect(rows()[0]).toBe("Everything else2.4k");
    expect(screen.queryByRole("button", { name: "Compact context" })).toBeNull();
  });

  it("keeps a list that can't be drawn to its popover", async () => {
    vi.stubGlobal("moonvane", { viewFailed: async () => "a1b2c3" });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    strip({}, null as unknown as ContextParts);
    fireEvent.click(meterOf());
    expect((await screen.findByRole("alert")).textContent).toContain("The list couldn't be shown");
    expect(meterOf()).toBeTruthy();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("says why it can't be read, and asks again", async () => {
    const onReadAgain = vi.fn();
    strip({ onReadAgain }, { error: "Claude Code didn't answer" });
    fireEvent.click(meterOf());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Couldn't read what fills the context: Claude Code didn't answer",
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onReadAgain).toHaveBeenCalledTimes(1);
  });
});

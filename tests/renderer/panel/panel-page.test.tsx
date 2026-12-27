// @vitest-environment jsdom
import type { Discussion } from "@moonvane/azure-devops/protocol";
import "../../helpers/setup-ui-sdk.js";
import { act, fireEvent, screen } from "@testing-library/react";
import type { Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { installBridge } from "../../../src/renderer/example/bridge.js";
import { type Entry, quickSurfaceReply, type Waiting } from "../../../src/shared/cards.js";
import { mentionEntry } from "../../../src/shared/entries.js";

// The panel's page as `src/renderer/panel/main.tsx` puts it together, on the visual checks' stub of main's bridge.

// The page makes its own root and never takes it down, so the test keeps it to do that.
const roots = vi.hoisted(() => [] as Root[]);
vi.mock("react-dom/client", async (original) => {
  const real = await original<typeof import("react-dom/client")>();
  return {
    ...real,
    createRoot: (...args: Parameters<typeof real.createRoot>) => {
      const root = real.createRoot(...args);
      roots.push(root);
      return root;
    },
  };
});

afterEach(() => {
  act(() => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

const session: SessionInfo = { id: "1", cwd: "/work/billing", title: "Billing", state: "running", startedAt: 1 };
const approval: Waiting = {
  sessionId: "1",
  since: 0,
  card: { id: "a", kind: "approval", tool: "Bash", detail: "npm test", rule: null },
};
const surface: Waiting = {
  sessionId: "1",
  since: 0,
  card: {
    ...{ kind: "surface", id: "pr", title: "Feedback", slot: "stage", asker: "Main", confidence: null },
    ...{ recommended: null, choices: [{ id: "a", title: "Build it now" }], multi: false, openedAt: 0 },
  },
} as Waiting;
const mention: Discussion = {
  ...{ organization: "shop", project: "Payments", id: 1, type: "Task", title: "Retry", comments: [], url: "" },
  waits: "you",
  with: { name: "Anna" },
  comment: { id: 1, author: { name: "Anna" }, text: "In which language?", created: "2026-12-20T09:00:00Z" },
  mention: "new",
};

/** Opens the page with `waiting` in the queue; `change` sets what else main answers. */
async function open(waiting: Entry[], change: (bridge: Window["moonvane"]) => void = () => undefined) {
  // Each opening is a new page, which starts without a bridge.
  Reflect.deleteProperty(window, "moonvane");
  installBridge({ past: [], sessions: [session], waiting, inbox: { state: "signed-out" }, diffs: [] });
  change(window.moonvane);
  document.body.innerHTML = '<div id="root"></div>';
  vi.resetModules();
  await act(async () => void (await import("../../../src/renderer/panel/main.js")));
}
const answers = (answer: Window["moonvane"]["needsYou"]["answer"]) => (bridge: Window["moonvane"]) =>
  void (bridge.needsYou.answer = answer);
const allow = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Allow/ })));

describe("the menu-bar answer panel's page", () => {
  it("shows the card that waits with its session, and sends your answer to that session", async () => {
    const answer = vi.fn(async () => true);
    await open([approval], answers(answer));
    expect(screen.getByText("Billing")).toBeTruthy();
    expect(screen.getByText("npm test")).toBeTruthy();
    await allow();
    expect(answer.mock.calls).toEqual([["1", { type: "answer", id: "a", answer: { decision: "allow" } }]]);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("starts a proposal again after one that couldn't, which comes back as the same card", async () => {
    const answer = vi.fn(async () => true);
    const proposal: Waiting = {
      ...{ sessionId: "1", since: 0 },
      card: {
        ...{ id: "p", kind: "proposal", mode: null, model: null, problem: "No git here." },
        sessions: [
          {
            folder: "/work/shop-web",
            name: "#4211 Date filter",
            brief: "Fix it.",
            branch: "lanes/4211",
            owns: "reports",
          },
        ],
      },
    };
    await open([proposal], answers(answer));
    const start = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Start 1/ })));
    await start();
    await start();
    expect(answer).toHaveBeenCalledTimes(2);
  });

  it("sends a surface's choice as its reply", async () => {
    const answer = vi.fn(async () => true);
    await open([surface], answers(answer));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Build it now" })));
    const reply = quickSurfaceReply("pr", "a");
    expect(answer.mock.calls).toEqual([["1", { type: "surface-reply", id: "pr", reply }]]);
  });

  it("says when an answer came too late or couldn't be sent, until one lands", async () => {
    const answer = vi.fn(async () => true);
    answer.mockResolvedValueOnce(false).mockRejectedValueOnce(new Error("The session is gone"));
    await open([approval], answers(answer));
    await allow();
    expect(screen.getByRole("alert").textContent).toBe("That card was already answered or closed.");
    await allow();
    expect(screen.getByRole("alert").textContent).toBe("Not sent: The session is gone");
    await allow();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows what else waits under the card, and opens the window on the one you click", async () => {
    const opened = vi.fn(async () => undefined);
    await open([approval, mentionEntry(mention)], (bridge) => void (bridge.needsYou.open = opened));
    expect(screen.getByText("1 more waiting")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /In which language\?/ }));
    expect(opened).toHaveBeenCalledExactlyOnceWith("mention:shop/1/1");
  });

  it("works with only the minimal panel bridge and names plan sessions from the card's planTitle", async () => {
    const trust: Waiting = {
      sessionId: "1",
      since: 0,
      planTitle: "Payment refactor",
      card: {
        id: "t",
        kind: "trust",
        cwd: "/work/billing",
        settings: { files: ["CLAUDE.md"], hooks: [], mcpServers: [], unreadable: [] },
      },
    };
    await open([trust], (bridge) => {
      // preload-panel.cts never exposes `plan` to the menu-bar answer panel.
      Reflect.deleteProperty(bridge, "plan");
    });
    expect(screen.getByText("Payment refactor")).toBeTruthy();
    expect(screen.getByText(/all phases of this plan/i)).toBeTruthy();
  });
});

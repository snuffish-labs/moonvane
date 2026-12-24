// @vitest-environment jsdom
import type { Discussion, NewComment } from "@moonvane/azure-devops/protocol";
import "../../helpers/setup-ui-sdk.js";
import { act, fireEvent, screen } from "@testing-library/react";
import type { Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SessionInfo } from "../../../src/main/sessions/sessions.js";
import { quickSurfaceReply, type Waiting } from "../../../src/shared/cards.js";
import { installBridge } from "../../visual/bridge.js";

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
const comment: NewComment = {
  ...{ organization: "acme", repositoryId: "r1", pull: 42, title: "Fix billing", thread: 7, comment: 1 },
  ...{ author: "Mina", text: "Handle empty input", path: null, line: null, published: "2026-12-17T10:00:00Z" },
};
const mention = (id: number, state: Discussion["mention"]): Discussion => ({
  ...{ organization: "shop", project: "Payments", id, type: "Task", title: "Retry", comments: [], url: "" },
  waits: "you",
  with: { name: "Anna" },
  comment: { id: 1, author: { name: "Anna" }, text: `About ${id}`, created: "2026-12-20T09:00:00Z" },
  mention: state,
});

/** Opens the page with `waiting` in the queue; `change` sets what else main answers. */
async function open(waiting: Waiting[], change: (bridge: Window["moonvane"]) => void = () => undefined) {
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

  it("lists new mentions, comments and pushes, and opens the window on the one you click", async () => {
    const opened = vi.fn(async () => undefined);
    const push = { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: null };
    await open([], (bridge) => {
      bridge.sessions = (fn) => {
        fn([{ ...session, push }]);
        return () => undefined;
      };
      bridge.pulls.onComments = (fn) => {
        fn([comment]);
        return () => undefined;
      };
      bridge.discussions.onChange = (fn) => {
        fn({ state: "synced", items: [mention(1, "new"), mention(2, "old")] } as Parameters<typeof fn>[0]);
        return () => undefined;
      };
      bridge.needsYou.open = opened;
    });
    expect(screen.getByText("1 push, 1 mention and 1 comment waiting")).toBeTruthy();
    expect(screen.queryByText("About 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /About 1/ }));
    expect(opened).toHaveBeenCalledExactlyOnceWith("mention:shop/1/1");
  });

  it.each([
    ["Couldn't read PR comments: no answer", "pulls", "onComments"],
    ["Couldn't read your mentions: no answer", "discussions", "onChange"],
  ] as const)("says: %s", async (words, part, on) => {
    await open([], (bridge) => {
      Object.assign(bridge[part], {
        [on]: (_: unknown, failed: (err: Error) => void) => {
          failed(new Error("no answer"));
          return () => undefined;
        },
      });
    });
    expect(screen.getByRole("alert").textContent).toBe(words);
  });
});

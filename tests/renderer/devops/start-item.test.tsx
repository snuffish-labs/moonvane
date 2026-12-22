// @vitest-environment jsdom
import type { WorkItemDetails, WorkItemKey } from "@moonvane/azure-devops/protocol";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { draftFrom, draftFromBuild, type ItemDraft } from "../../../src/renderer/devops/start/item-draft.js";
import { Home, useHomeDraft } from "../../../src/renderer/home/Home.js";
import { details, PARENT, TASK } from "./work-item-details.js";

afterEach(cleanup);

const CHILD = { ...TASK, related: { parent: { ...PARENT, criteria: null }, children: [], beside: [] } };
const azure = (items: WorkItemDetails[], start = { folder: "/work/shop-api" as string | null, discussions: true }) => ({
  read: vi.fn(async ({ id }: WorkItemKey) => {
    const item = items.find((i) => i.id === id);
    if (!item) throw new Error("Azure DevOps answered 404 Not Found");
    return item;
  }),
  start: vi.fn(async () => start),
});
const KEY = { organization: "shop", id: 9108 };

describe("reading a work item to start from", () => {
  it("reads the item and its parent, and takes the project's folder", async () => {
    const items = azure([CHILD, PARENT]);
    const draft = await draftFrom(KEY, items);
    expect(draft).toMatchObject({
      item: { organization: "shop", id: 9108, project: "Payments", title: "Email the customer" },
      folder: "/work/shop-api",
      missing: [],
    });
    expect(draft.parts.map((p) => p.name)).toEqual(["The task", "Its item", "Discussion", "Branch", "Pull request"]);
    expect(items.start).toHaveBeenCalledWith(draft.item);
  });

  it("says what couldn't be read, and leaves discussions out when Settings do", async () => {
    const torn = details(9108, {
      related: CHILD.related,
      comments: { error: "it answered 403" },
      pulls: [{ id: 1493, error: "it answered 404" }],
    });
    const draft = await draftFrom(KEY, azure([torn]));
    expect(draft.missing).toEqual([
      "#9012, which it belongs to, couldn't be read: Azure DevOps answered 404 Not Found",
      "The discussion couldn't be read: it answered 403",
      "Pull request !1493 couldn't be read: it answered 404",
    ]);
    const quiet = await draftFrom(KEY, azure([CHILD, PARENT], { folder: null, discussions: false }));
    expect(quiet.parts.map((p) => p.name)).not.toContain("Discussion");
    await expect(draftFrom(KEY, azure([]))).rejects.toThrow("404");
  });
});

const BUILD = {
  ...{ organization: "shop", project: "Payments", id: 7, pipeline: "shop-api", branch: "feature/9108-mail" },
  ...{ commit: "c1", repositoryId: "r1", finished: "2026-01-20T08:47:00Z", url: "https://example.test/7" },
};
const STEP = { step: "npm test", log: "a\nb ##[error] card digits", left: 120 };

describe("reading a failed build to fix", () => {
  it("gives Claude the failed step's log, and says how much of it was left out", async () => {
    const log = vi.fn(async () => STEP);
    const draft = await draftFromBuild(BUILD, KEY, azure([CHILD, PARENT]), { log });
    expect(draft).toMatchObject({ item: { id: 9108 }, title: "Fix the build", folder: "/work/shop-api", missing: [] });
    expect(draft.words).toMatch(/^The build on feature\/9108-mail failed\./);
    expect(draft.parts.map((p) => p.name)).toEqual(expect.arrayContaining(["The build’s log", "The task", "Its item"]));
    expect(draft.parts[0]).toMatchObject({ detail: "npm test: 2 lines, 120 left out" });
    expect(draft.parts[0]?.text).toContain("120 lines are left out");
    expect(draft.parts[0]?.text).toContain("card digits");
  });

  it("works without an item, a log or the right to read logs, and says so", async () => {
    const refused = { log: () => Promise.reject(new Error("Azure DevOps answered 403")) };
    const draft = await draftFromBuild(BUILD, null, azure([]), refused);
    expect(draft).toMatchObject({ item: null, project: "Payments" });
    expect(draft.missing).toEqual(["The build's log couldn't be read: Azure DevOps answered 403"]);
    expect(draft.parts.map((p) => p.detail)).toEqual(["shop-api, without its log"]);
    const log = vi.fn(async () => STEP);
    const off = await draftFromBuild(BUILD, null, azure([], { folder: null, discussions: false }), { log });
    expect(log).not.toHaveBeenCalled();
    expect(off.parts[0]?.text).not.toContain("card digits");
    const early = await draftFromBuild(BUILD, null, azure([]), { log: async () => null });
    expect(early.parts[0]?.detail).toBe("shop-api, which failed before a step ran");
  });
});

const recent = [{ path: "/work/notes", name: "notes", lastUsed: 0, sessions: 1 }];

function Held(props: { from: ItemDraft; onStart: () => Promise<void>; pickFolder: () => Promise<string> }) {
  const { from, ...rest } = props;
  const draft = useHomeDraft();
  const none = async () => undefined;
  return (
    <>
      <button type="button" onClick={() => draft.startFrom(from)}>
        From the item
      </button>
      <button type="button" onClick={draft.forget}>
        New session
      </button>
      <Home
        {...{ mac: false, lastFolder: null, now: 0, defaultModel: null, covered: false, recent, draft }}
        readFolder={async () => ({ branch: "main", uncommitted: 0, files: [], earlier: 0, last: null })}
        onRunPlan={none}
        onReview={none}
        onContinue={none}
        onResume={() => undefined}
        {...rest}
      />
    </>
  );
}

async function home(start?: Parameters<typeof azure>[1], written = "") {
  const from = await draftFrom(KEY, azure([CHILD, PARENT], start));
  const onStart = vi.fn(async (_at: unknown, _first: { text: string }) => undefined);
  const pickFolder = vi.fn(async () => "/work/shop-api");
  render(<Held from={from} onStart={onStart as never} pickFolder={pickFolder} />);
  if (written) fireEvent.change(box(), { target: { value: written } });
  await click("From the item");
  return { onStart, pickFolder };
}
const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
const listed = () =>
  within(screen.getByRole("list", { name: "What Claude reads" }))
    .getAllByRole("listitem")
    .map((li) => li.querySelector("strong")?.textContent);

describe("home for a work item", () => {
  it("sends the words with exactly the parts that are listed", async () => {
    const { onStart } = await home();
    expect(box().value).toBe("Do #9108, Email the customer.");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Start #9108 in shop-api?");
    expect(listed()).toEqual(["The task", "Its item", "Discussion", "Branch", "Pull request"]);
    await click("Leave out: Discussion");
    expect(listed()).toEqual(["The task", "Its item", "Branch", "Pull request"]);
    await click(/^Send/);
    const [at, first] = onStart.mock.calls[0] ?? [];
    expect(at).toMatchObject({ cwd: "/work/shop-api" });
    expect(first?.text).toMatch(/^Do #9108, Email the customer\.\n/);
    expect(first?.text.match(/^## .*/gm)).toEqual(["## The task", "## Its item", "## Branch", "## Pull request"]);
    expect(first?.text).not.toContain("Which language?");
  });

  it("asks for the folder when the project has none, instead of taking the last one", async () => {
    const { onStart } = await home({ folder: null, discussions: true });
    expect(screen.getByText(/doesn’t know where the code of Payments is/)).toBeTruthy();
    expect(button(/^Send/).disabled).toBe(true);
    await act(async () => void fireEvent.keyDown(box(), { key: "o", ctrlKey: true }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Choose another folder/ }));
    await waitFor(() => expect(button(/^Send/).disabled).toBe(false));
    expect(screen.queryByText(/doesn’t know where/)).toBeNull();
    await click(/^Send/);
    expect(onStart.mock.calls[0]?.[0]).toMatchObject({ cwd: "/work/shop-api" });
  });

  it("is forgotten by a new session until the user writes, and keeps what was written before", async () => {
    await home(undefined, "Look at the queue");
    expect(box().value).toBe("Do #9108, Email the customer.\n\nLook at the queue");
    await click("New session");
    expect(listed()).toHaveLength(5);
    fireEvent.change(box(), { target: { value: "Do #9108, Email the customer." } });
    await click("New session");
    expect(box().value).toBe("");
    expect(screen.queryByRole("list", { name: "What Claude reads" })).toBeNull();
  });
});

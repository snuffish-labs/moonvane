// @vitest-environment jsdom
// Adding sub-issues to an issue on GitHub (plan GH11, board GH-sub-issues).
import type { Made, NewTasks, TaskSuggestion } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { type Found, TasksSheet } from "../../../src/renderer/devops/item/Tasks.js";
import { issuePage } from "../../../src/renderer/example/issue-page.js";

afterEach(cleanup);

const ISSUE = issuePage(Date.now());
const SUGGESTED: TaskSuggestion = {
  tasks: [
    { title: "Take a comma", hours: null, text: "As in 59,33. Ask @tove." },
    { title: "Take N and S", hours: null, text: "As in 59 N." },
  ],
  ...{ like: [], discussion: true },
};

function Page(props: { split: () => Promise<TaskSuggestion>; createTasks: () => Promise<Made> }) {
  const [found, onFound] = useState<Found | null>(null);
  const [open, setOpen] = useState(true);
  const [items] = useState({
    ...{ ...props, read: async () => ISSUE },
    teammates: async () => [
      { id: "sam-lind", name: "sam-lind", you: true as const },
      { id: "tove", name: "tove" },
    ],
  });
  if (!open) return null;
  const nothing = () => undefined;
  return (
    <TasksSheet
      {...{ items, found, onFound, onLate: nothing, onChanged: nothing }}
      item={{ organization: ISSUE.organization, id: ISSUE.id, title: ISSUE.title }}
      onClose={() => setOpen(false)}
    />
  );
}

function show(split: () => Promise<TaskSuggestion> = async () => SUGGESTED) {
  const createTasks = vi.fn(async (_: unknown, _asked: NewTasks): Promise<Made> => ({ state: "sent", made: [190] }));
  render(<Page split={split} createTasks={createTasks as unknown as () => Promise<Made>} />);
  return createTasks;
}
const press = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const text = (of: string) => screen.queryByRole<HTMLTextAreaElement>("textbox", { name: `Text of “${of}”` });
const change = (at: HTMLElement, value: string) => fireEvent.change(at, { target: { value } });

it("makes the ticked ones with their texts and who gets them, and only when you say so", async () => {
  const createTasks = show();
  await screen.findByRole("button", { name: /^Create 2 sub-issues/ });
  expect(screen.getByText("Claude's suggestion, from the issue and its discussion")).toBeTruthy();
  // The first is open to show that there is a text, and the next opens.
  expect(text("Take a comma")?.value).toBe("As in 59,33. Ask @tove.");
  expect(text("Take N and S")).toBeNull();
  press(/^Text of “Take N and S”/);
  change(text("Take N and S") as HTMLElement, "As in 59 N and 18 E.");
  fireEvent.change(await screen.findByRole("combobox", { name: "Who gets “Take N and S”" }), {
    target: { value: "sam-lind" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: "Make “Take a comma”" }));
  expect(createTasks).not.toHaveBeenCalled();
  press(/^Create 1 sub-issue/);
  await waitFor(() => expect(createTasks).toHaveBeenCalledOnce());
  expect(createTasks.mock.calls[0]?.[1]).toMatchObject({
    children: [188, 189],
    tasks: [{ title: "Take N and S", text: "As in 59 N and 18 E.", who: "sam-lind", hours: null }],
  });
});

it("says whom a text tells, also one that is folded", async () => {
  show();
  await screen.findByText(/and @tove, named in a text/);
  press(/^Text of “Take a comma”/);
  expect(screen.getByText(/and @tove, named in a text/)).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: "Make “Take a comma”" }));
  expect(screen.queryByText(/named in a text/)).toBeNull();
});

it("lets you write your own with N while Claude reads, and keeps it when Claude answers", async () => {
  let answer = (_: TaskSuggestion) => {};
  show(() => new Promise((done) => (answer = done)));
  await screen.findByRole("button", { name: /^Write one of your own/ });
  expect(screen.getByText("Claude is reading the issue…")).toBeTruthy();
  fireEvent.keyDown(document.body, { key: "n" });
  const title = screen.getByRole("textbox", { name: "Title" });
  expect(document.activeElement).toBe(title);
  expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Create 1 sub-issue/ }).disabled).toBe(true);
  change(title, "Now I type n");
  fireEvent.keyDown(title, { key: "n" });
  expect(screen.getAllByRole("textbox", { name: "Title" })).toHaveLength(1);
  answer(SUGGESTED);
  await screen.findByRole("button", { name: /^Create 3 sub-issues/ });
  const titles = screen.getAllByRole<HTMLInputElement>("textbox", { name: "Title" });
  expect(titles.map((t) => t.value)).toEqual(["Take a comma", "Take N and S", "Now I type n"]);
  // What you write in stays where it is.
  expect(document.activeElement).toBe(titles[2]);
});

it("still takes your own when Claude can't suggest any", async () => {
  const createTasks = show(() => Promise.reject(new Error("Claude is signed out")));
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't suggest sub-issues. Claude is signed out");
  expect(screen.queryByText(/Claude found no/)).toBeNull();
  press(/^Write one of your own/);
  change(screen.getByRole("textbox", { name: "Title" }), "Mine");
  press(/^Create 1 sub-issue/);
  await waitFor(() => expect(createTasks.mock.calls[0]?.[1].tasks).toMatchObject([{ title: "Mine", text: "" }]));
});

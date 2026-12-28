import { expect, it, vi } from "vitest";
import type { SprintItem, WorkItemDetails } from "../../src/protocol.js";
import { splitRequest, splitsIn, tasksOf } from "../../src/work/split.js";

const story = (id: number, tasks: number[]) =>
  ({
    id,
    title: `Story ${id}`,
    tasks: tasks.map((t) => ({ id: t, title: `Task ${t}`, category: t === 14 ? "proposed" : "inProgress" })),
  }) as SprintItem;

const ESTIMATE = "Microsoft.VSTS.Scheduling.OriginalEstimate";
const REMAINING = "Microsoft.VSTS.Scheduling.RemainingWork";
const DONE = "Microsoft.VSTS.Scheduling.CompletedWork";

it("goes by the three items split into the most tasks, with what each task was thought to take", async () => {
  const get = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json({
      value: [
        { id: 11, fields: { [ESTIMATE]: 5, [REMAINING]: 0 } },
        { id: 12, fields: { [REMAINING]: 1, [DONE]: 3 } },
        // Without what is done, what remains says little of a task that has started.
        { id: 13, fields: { [REMAINING]: 1 } },
        { id: 14, fields: { [REMAINING]: 8 } },
      ],
    }),
  );
  const items = [
    story(1, [11, 12, 13, 14]),
    story(2, [21]),
    story(3, [31, 32]),
    story(4, [41, 42]),
    story(5, [51, 52]),
  ];
  const splits = await splitsIn("shop", [story(9, [91, 92, 93, 94]), ...items], 9, "auth", get as typeof fetch);
  expect(splits.map((s) => s.id)).toEqual([1, 3, 4]);
  expect(splits[0]?.tasks).toEqual([
    { title: "Task 11", hours: 5 },
    { title: "Task 12", hours: 4 },
    { title: "Task 13", hours: null },
    { title: "Task 14", hours: 8 },
  ]);
  expect(JSON.parse(String(get.mock.calls[0]?.[1]?.body)).ids).toEqual([11, 12, 13, 14, 31, 32, 41, 42]);
});

it("reads nothing when no item was split", async () => {
  const get = vi.fn();
  expect(await splitsIn("shop", [story(2, [21])], 9, "auth", get)).toEqual([]);
  expect(get).not.toHaveBeenCalled();
});

it("tells Claude what the item says, the tasks it has and how others were split, and lets it read nothing else", () => {
  const item = {
    id: 9063,
    type: "User Story",
    title: "Pay with a gift card",
    description: { format: "html", text: "<p>Both in one order.</p>" },
    steps: null,
    criteria: {
      format: "html",
      text: "<style>p { color: red }</style><ul><li\nstyle='x'>Both are given back</li><li>One receipt</li></ul>",
    },
    related: { parent: null, children: [{ title: "Read the balance" }] },
  } as unknown as WorkItemDetails;
  const like = [{ id: 9012, title: "Retry", tasks: [{ title: "Set the retries", hours: 4 }] }];
  const request = splitRequest("/empty", item, like);
  expect(request.noTools).toBe(true);
  expect(request.prompt).toContain('User Story #9063, "Pay with a gift card"');
  expect(request.prompt).toContain("<description>\nBoth in one order.\n</description>");
  expect(request.prompt).toContain("<criteria>\nBoth are given back\nOne receipt\n</criteria>");
  expect(request.prompt).not.toContain("<steps>");
  expect(request.prompt).toContain("Suggest only what is missing:\n- Read the balance");
  expect(request.prompt).toContain('How the team split #9012, "Retry":\n- Set the retries (4 h)');
  // It would suggest the tasks there are.
  const unread = { ...item, related: { error: "answered 429" } };
  const long = { ...item, description: { format: "markdown" as const, text: "x".repeat(200_000) } };
  expect(splitRequest("/empty", long, like).prompt).toContain("(the rest is cut)");
  expect(() => splitRequest("/empty", unread, like)).toThrow("Couldn't read the tasks of #9063: answered 429");
});

it("takes only tasks with a title, and hours that are a guess at something", () => {
  const tasks = [
    { title: " Read the\nbalance ", hours: 3 },
    { title: "x".repeat(300), hours: 2 },
    { title: "Tell support", hours: 0 },
    { title: " ", hours: 1 },
    "x",
  ];
  expect(tasksOf({ tasks })).toEqual([
    { title: "Read the balance", hours: 3 },
    { title: "x".repeat(255), hours: 2 },
    { title: "Tell support", hours: null },
  ]);
  expect(() => tasksOf({})).toThrow("without tasks");
});

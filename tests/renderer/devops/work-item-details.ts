import type { WorkItemDetails } from "@moonvane/azure-devops/protocol";

export const details = (id: number, over: Partial<WorkItemDetails> = {}): WorkItemDetails => ({
  organization: "shop",
  project: "Payments",
  id,
  type: "Task",
  title: `Item ${id}`,
  state: "New",
  category: "proposed",
  assigned: null,
  rev: 1,
  sprint: "Payments",
  createdBy: { name: "Anna Lind" },
  description: null,
  criteria: null,
  steps: null,
  severity: null,
  foundIn: null,
  remaining: null,
  related: { parent: null, children: [], beside: [] },
  comments: [],
  branches: [],
  pulls: [],
  morePulls: 0,
  attachments: [],
  failed: null,
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
  ...over,
});
export const html = (text: string) => ({ format: "html" as const, text });
const comment = (id: number, name: string, text: string) => ({
  id,
  author: { name },
  text: html(text),
  created: "2026-01-20T09:12:00Z",
  edited: false,
});

/** A task with a parent, a discussion, a branch and a pull request. */
export const TASK = details(9108, {
  title: "Email the customer",
  description: html("<p>One email.</p><ul><li>With a link</li></ul>"),
  comments: [comment(1, "Anna Lind", "<div>Which language?</div>")],
  branches: ["feature/9012-retry-cards"],
  pulls: [
    {
      id: 1493,
      repositoryId: "r1",
      repository: "web",
      project: "Payments",
      title: "Retry",
      status: "active",
      head: "c1",
      approvals: 0,
      reviewers: 1,
      url: "https://example.test/1493",
    },
  ],
});
export const PARENT = details(9012, {
  type: "User Story",
  title: "Retry payments",
  description: html("We cancel at once."),
  criteria: html("<ul><li>Tried three times</li></ul>"),
});

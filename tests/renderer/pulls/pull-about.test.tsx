// @vitest-environment jsdom

import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Findable } from "../../../src/renderer/find/Findable.js";
import { Description, Details } from "../../../src/renderer/pulls/About.js";
import { findWord } from "../../helpers/find.js";

afterEach(cleanup);

const NOW = Date.parse("2026-12-16T12:00:00Z");
const pull = (over: Partial<InboxPull> = {}): InboxPull => ({
  organization: "contoso",
  project: "Web shop",
  repository: "web-shop",
  projectId: "p-shop",
  repositoryId: "r-web-shop",
  id: 1482,
  title: "Checkout: retry failed card payments",
  author: { id: "anna", name: "Anna L." },
  created: "2026-12-16T10:00:00Z",
  draft: false,
  source: "feature/retry-cards",
  target: "main",
  head: "abc",
  conflicts: false,
  reviewers: [],
  stats: { files: 1, added: 1, removed: 0 },
  checks: { build: "none", policies: { passed: 0, required: 0 }, list: [] },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: ["payments", "needs-qa"],
  about: { description: "", workItems: [], titlesError: null },
  url: "https://dev.azure.com/contoso/Web%20shop/_git/web-shop/pullrequest/1482",
  me: "me",
  askedAs: "me",
  group: "waiting",
  firstRead: null,
  toWorkThrough: null,
  ...over,
});
const says = (description: string) => pull({ about: { description, workItems: [], titlesError: null } });
const description = () => screen.getByRole("region", { name: "Description" });

describe("the author's description", () => {
  it("shows a short one whole, as Markdown, with nothing to unfold", () => {
    render(<Description pull={says("Cards are **tried again**.\n\n- Three more times\n- A longer wait each time")} />);
    expect(description().querySelector("strong")?.textContent).toBe("tried again");
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Three more times",
      "A longer wait each time",
    ]);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("opens a long one with its first whole lines, and shows all of it on Show all", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}.`);
    render(<Description pull={says(lines.join("\n\n"))} />);
    expect(description().textContent).toContain("Paragraph 1.");
    expect(description().textContent).not.toContain("Paragraph 30.");
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(description().textContent).toContain("Paragraph 30.");
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(description().textContent).not.toContain("Paragraph 30.");
  });

  it("says when there is none, and why when it can't be read", () => {
    const { rerender } = render(<Description pull={says("")} />);
    expect(description().textContent).toContain("Anna L. wrote no description.");
    rerender(<Description pull={pull({ about: { error: "Azure DevOps answered 500" } })} />);
    expect(description().textContent).toContain("Couldn't read the description: Azure DevOps answered 500");
  });
});

describe("the details", () => {
  it("lists the tags, the branches, each work item as a link, and the age", () => {
    const workItems = [
      { id: 9012, title: "Fewer lost orders" },
      { id: 9013, title: null },
    ];
    render(<Details pull={pull({ about: { description: "", workItems, titlesError: null } })} now={NOW} />);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["payments", "needs-qa"]);
    expect(screen.getByRole("region", { name: "Details" }).textContent).toContain("feature/retry-cards into main");
    expect(screen.getByRole("link", { name: "#9012 Fewer lost orders ↗" }).getAttribute("href")).toBe(
      "https://dev.azure.com/contoso/Web%20shop/_workitems/edit/9012",
    );
    expect(screen.getByRole("link", { name: "#9013 ↗" })).toBeTruthy();
    expect(screen.getByText("opened 2h ago")).toBeTruthy();
  });

  it("says which scope the titles need when they can't be read", () => {
    const about = { description: "", workItems: [{ id: 9012, title: null }], titlesError: "Azure DevOps refused" };
    render(<Details pull={pull({ about, tags: [] })} now={NOW} />);
    expect(screen.queryByRole("list", { name: "Tags" })).toBeNull();
    expect(screen.getByText(/Azure DevOps refused\. A token needs Work Items \(Read\)/)).toBeTruthy();
  });
});

it("shows all of a long description when ⌘F goes to a word further down", async () => {
  const text = [...Array.from({ length: 14 }, (_, i) => `Paragraph ${i}.`), "The crate is last."].join("\n\n");
  render(
    <Findable>
      <Description pull={says(text)} />
    </Findable>,
  );
  expect(description().textContent).not.toContain("crate");
  expect((await findWord("crate")).count).toBe("1 of 1");
  expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
});

it("keeps the rest of a code block code while ⌘F looks through it", async () => {
  const code = Array.from({ length: 14 }, (_, i) => `# step ${i}`);
  render(
    <Findable>
      <Description pull={says(["```sh", ...code, "```", "The crate is last."].join("\n"))} />
    </Findable>,
  );
  await findWord("no such word");
  const rest = description().querySelector("[data-folded-text]");
  expect(rest?.querySelector("pre")?.textContent).toContain("# step 13");
  expect(rest?.querySelector("h1")).toBeNull();
  expect(rest?.querySelector("p")?.textContent).toBe("The crate is last.");
});

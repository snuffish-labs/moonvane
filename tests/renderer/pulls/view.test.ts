// @vitest-environment jsdom
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { afterEach, describe, expect, it } from "vitest";
import type { NextPull } from "../../../src/renderer/pulls/next.js";
import {
  inView,
  leftOut,
  PLAIN,
  peopleIn,
  readView,
  repositoriesIn,
  sectionsOf,
  type View,
  writeView,
} from "../../../src/renderer/pulls/view.js";

afterEach(() => localStorage.clear());

type Over = Partial<Pick<InboxPull, "created" | "draft" | "group">> & {
  by?: string;
  repo?: string;
  minutes?: number;
  on?: NextPull;
  to?: NextPull["group"];
};
const entry = (id: number, over: Over = {}): NextPull => {
  const { by = "Anna Lind", repo = "shop-api", minutes, on, to = "review", ...rest } = over;
  return {
    pull: {
      organization: "contoso",
      id,
      author: { id: by, name: by },
      repository: repo,
      repositoryId: repo,
      created: `2026-12-${20 - id}T10:00:00Z`,
      draft: false,
      group: "waiting",
      firstRead: minutes === undefined ? null : { state: "read", read: { signals: { minutes } } },
      ...rest,
    } as InboxPull,
    group: to,
    reason: null,
    on: on?.pull ?? null,
  };
};
const said = (entries: NextPull[], view: Partial<View>) =>
  sectionsOf(entries, { ...PLAIN, ...view }).map((s) => `${s.title}: ${s.rows.map((e) => e.pull.id).join(" ")}`);

describe("grouping and sorting", () => {
  const all = [
    entry(1, { minutes: 20 }),
    entry(2, { by: "Sara K", repo: "web-shop" }),
    entry(3, { minutes: 5, repo: "web-shop" }),
    entry(4, { group: "yours", by: "Sam K", to: "stuck" }),
  ];

  it("groups by what's next, by person and by repository, each group where its first one stood", () => {
    expect(said(all, {})).toEqual(["Review now: 1 2 3", "Yours, needs you: 4"]);
    expect(said(all, { group: "person" })).toEqual(["Anna: 1 3", "Sara: 2", "You: 4"]);
    expect(said(all, { group: "repository" })).toEqual(["shop-api: 1 4", "web-shop: 2 3"]);
  });

  it("sorts inside a group, those Claude hasn't timed last", () => {
    expect(said(all, { sort: "oldest" })[0]).toBe("Review now: 3 2 1");
    expect(said(all, { sort: "shortest" })[0]).toBe("Review now: 3 1 2");
  });

  it("draws one as built on another only where it stands under it", () => {
    const base = entry(1, { repo: "shop-api" });
    const top = entry(2, { on: base });
    const on = (entries: NextPull[], view: Partial<View>) =>
      sectionsOf(entries, { ...PLAIN, ...view }).flatMap((s) => s.rows.map((e) => e.on?.id ?? null));
    expect(on([base, top], {})).toEqual([null, 1]);
    expect(on([top], {})).toEqual([null]);
    expect(on([base, top], { sort: "oldest" })).toEqual([null, null]);
    expect(on([base, entry(3, { on: base, by: "Sara K" })], { group: "person" })).toEqual([null, null]);
  });
});

it("tells two of the same name apart, and you are one person in every organization", () => {
  const you = (id: number, by: string) => entry(id, { group: "yours", by });
  const all = [entry(1), entry(2, { by: "Anna Berg" }), entry(3, { by: "Sara K" }), you(4, "me-1"), you(5, "me-2")];
  expect(said(all, { group: "person" })).toEqual(["Anna Lind: 1", "Anna Berg: 2", "Sara: 3", "You: 4 5"]);
  expect(peopleIn(all).map((p) => p.name)).toEqual(["Anna Berg", "Anna Lind", "Sara", "You"]);
});

it("leaves out updates, drafts, and all but one repository or person, and says each", () => {
  const all = [
    entry(1),
    entry(2, { to: "deps", by: "Renovate" }),
    entry(3, { draft: true, repo: "web-shop" }),
    entry(4, { group: "yours", by: "Sam K" }),
  ];
  const left = (view: Partial<View>) => inView(all, { ...PLAIN, ...view }).map((e) => e.pull.id);
  expect(left({})).toEqual([1, 2, 3, 4]);
  expect(left({ updates: false, drafts: false })).toEqual([1, 4]);
  const [first] = repositoriesIn(all);
  expect(first).toEqual({ id: "contoso/shop-api", name: "shop-api" });
  expect(left({ repository: first ?? null })).toEqual([1, 2, 4]);
  const you = peopleIn(all).find((p) => p.name === "You") ?? null;
  expect(peopleIn(all).map((p) => p.name)).toEqual(["Anna", "Renovate", "You"]);
  expect(left({ person: you })).toEqual([4]);
  const view = { ...PLAIN, updates: false, person: you, repository: first ?? null };
  expect(leftOut(view).map((o) => o.text)).toEqual(["Only yours", "No dependency updates"]);
  expect(leftOut(view)[0]?.without).toEqual({ ...view, person: null });
  // One of a project's is said too, and the way back is to the project. On GitHub the title bar names it already.
  const inProject = { ...PLAIN, place: { id: "dev.azure.com/contoso/web", name: "web" }, repository: first ?? null };
  expect(leftOut(inProject)).toEqual([{ text: "Only shop-api", without: { ...inProject, repository: null } }]);
  expect(leftOut({ ...inProject, place: { id: "github.com/contoso/shop-api", name: "shop-api" } })).toEqual([]);
});

it("keeps the view, and takes what it doesn't know as never chosen", () => {
  const { place: _, repository: __, ...plain } = PLAIN;
  expect(readView()).toEqual(plain);
  const view = { ...plain, group: "person", sort: "oldest", drafts: false, person: { id: "a", name: "Anna" } } as const;
  writeView(view);
  expect(readView()).toEqual(view);
  localStorage.setItem(
    "moonvane.pullView",
    JSON.stringify({ group: "sprint", sort: 3, person: "Anna", updates: false }),
  );
  expect(readView()).toEqual({ ...plain, updates: false });
});

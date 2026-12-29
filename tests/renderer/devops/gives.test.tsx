// @vitest-environment jsdom

// The menus on who has an issue and on its milestone, beside what else happens to the issue meanwhile (#2133).

import type { SprintChoice, Teammate, Unsent, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { useGives } from "../../../src/renderer/devops/item/Gives.js";
import { lettingGo, useChangeSheet } from "../../../src/renderer/devops/item/Move.js";
import { CAN_GET_ONE, issuePage, MILESTONES } from "../../../src/renderer/example/issue-page.js";
import type { ItemsBridge } from "../../../src/shared/ipc.js";

afterEach(cleanup);

const NOW = Date.now();
/** The page's: you and Tove have it, in v2.4. */
const ISSUE = issuePage(NOW);
const MIRA = CAN_GET_ONE.find(({ name }) => name === "Mira K.") as Teammate;

const waits = (
  what: "assigned" | "sprint" | "state",
  from: string,
  to: string,
  held: Unsent["held"] = null,
): Unsent => ({
  ...{ organization: ISSUE.organization, id: ISSUE.id, key: "first", title: ISSUE.title, rev: ISSUE.rev, held },
  approved: {
    change: { what, from, to, rev: ISSUE.rev } as Extract<Unsent["approved"], { change: unknown }>["change"],
  },
});

function Facts(props: { item: WorkItemDetails; waiting?: Unsent[]; team?: Teammate[]; move: ItemsBridge["move"] }) {
  const { item, waiting = [], team = CAN_GET_ONE, move } = props;
  const items = {
    ...{ move, edit: vi.fn(), people: async () => [], linkables: async () => [] },
    teammates: async () => team,
    sprints: async (): Promise<SprintChoice[]> => MILESTONES,
  };
  const { ask, sheet } = useChangeSheet({ items, onChanged: vi.fn(), onLate: vi.fn(), onClosed: vi.fn() });
  const { gives } = useGives({ item, items, waiting, askFrom: () => ask, onUnfold: vi.fn() });
  return (
    <>
      {gives.assigned}
      {gives.sprint}
      {sheet}
    </>
  );
}

const show = (props: Omit<Parameters<typeof Facts>[0], "move">) => {
  const move = vi.fn<ItemsBridge["move"]>(async () => ({ state: "sent" }));
  const { rerender } = render(<Facts {...props} move={move} />);
  return { move, again: (next: typeof props) => rerender(<Facts {...next} move={move} />) };
};
const openMenu = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const person = (name: string) => screen.findByRole("menuitemcheckbox", { name, hidden: true });
const review = () => fireEvent.click(screen.getByRole("menuitem", { name: /^Review the change/, hidden: true }));
const send = (sheet: HTMLElement) => fireEvent.click(within(sheet).getByRole("button", { name: /^Send 1 change/ }));

it("starts who has it from your change that waits, so the next one doesn't undo it", async () => {
  const { move } = show({ item: ISSUE, waiting: [waits("assigned", "sam-lind, tove", "mira, sam-lind")] });
  openMenu(/^Who has it/);
  expect((await person("Tove N.")).getAttribute("aria-checked")).toBe("false");
  fireEvent.click(await person("You"));
  review();
  const sheet = await screen.findByRole("dialog");
  // Mira doesn't have it yet, and still goes by their name.
  expect(sheet.textContent).toContain("AssignedMira K., You to Mira K.");
  send(sheet);
  expect(move).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ from: "mira, sam-lind", to: "mira" }));
});

it("puts an issue back in the milestone it leaves with a change that waits", async () => {
  show({ item: ISSUE, waiting: [waits("sprint", ISSUE.sprint, ISSUE.project)] });
  openMenu(/^Milestone/);
  fireEvent.click(await screen.findByRole("menuitem", { name: /^v2.4/, hidden: true }));
  expect((await screen.findByRole("dialog")).textContent).toContain("no milestone to v2.4");
});

it("starts from what the issue has when what waits is held", async () => {
  const held = { why: "refused", error: "No" } as const;
  show({ item: ISSUE, waiting: [waits("assigned", "sam-lind, tove", "mira", held)] });
  openMenu(/^Who has it/);
  expect((await person("Tove N.")).getAttribute("aria-checked")).toBe("true");
  expect((await person("Mira K.")).getAttribute("aria-checked")).toBe("false");
});

it("keeps someone who was given the issue while the menu is open", async () => {
  const { move, again } = show({ item: ISSUE });
  openMenu(/^Who has it/);
  fireEvent.click(await person("Jonas B."));
  again({ item: { ...ISSUE, rev: ISSUE.rev + 1, people: [...(ISSUE.people ?? []), MIRA] } });
  expect((await person("Mira K.")).getAttribute("aria-checked")).toBe("true");
  review();
  send(await screen.findByRole("dialog"));
  expect(move).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ from: "mira, sam-lind, tove", to: "jonas, mira, sam-lind, tove" }),
  );
});

it("lets go of an old issue as it will be once what waits is out", async () => {
  const items = { read: async () => ISSUE, states: async () => ISSUE.goes, sprints: async () => [] };
  const given = [waits("assigned", "sam-lind, tove", "mira, sam-lind, tove")];
  expect((await lettingGo(items, ISSUE, "backlog", given)).to).toMatchObject({
    from: "mira, sam-lind, tove",
    to: "mira, tove",
  });
  const closed = [waits("state", ISSUE.state, "Not planned")];
  await expect(lettingGo(items, ISSUE, "finished", closed)).rejects.toThrow("which waits to go out");
  // What waits for another issue says nothing of this one.
  const other = closed.map((one) => ({ ...one, id: 1 }));
  expect((await lettingGo(items, ISSUE, "finished", other)).to).toMatchObject({ to: "Not planned" });
});

it("tells people with the same name apart by their login, in the menu and on the sheet", async () => {
  const team = [...CAN_GET_ONE, { id: "alex-s", name: "Alex S." }, { id: "asmith", name: "Alex S." }];
  show({ item: ISSUE, team });
  openMenu(/^Who has it/);
  expect(await person("Alex S. (alex-s)")).toBeTruthy();
  fireEvent.click(await person("Alex S. (asmith)"));
  review();
  expect((await screen.findByRole("dialog")).textContent).toContain("to You, Tove N., Alex S. (asmith)");
});

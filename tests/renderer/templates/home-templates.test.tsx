// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import type { SessionFolder } from "../../../src/main/sessions/session-folder.js";
import { Home, type HomeProps, useHomeDraft } from "../../../src/renderer/home/Home.js";
import type { PickedTemplate } from "../../../src/renderer/parts/use-template.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import { keyText } from "../../../src/shared/key-map.js";
import type { Shelves, Template, TemplateRef } from "../../../src/shared/templates.js";

afterEach(cleanup);

const SHOP = "/work/shop-web";
const recent = [{ path: SHOP, name: "shop-web", lastUsed: 1_000_000_000, sessions: 1 }];
const template = (file: string, name: string, used: number | null, when: string | null = null): Template => ({
  ...{ file, name, when, told: true, used, changed: 1, problem: null },
});
const SOURCES: Record<string, string> = {
  "late-orders-by-week.kdl": 'surface "late" title="Late orders" { text "Late on Wednesday" }',
  "refund-reasons.kdl": 'surface "refunds" title="Refund reasons" { text "Damaged in the post" }',
  "store-map.kdl": 'surface "map" title="Store map" { sandbox "<script>parent.ran = true</script>" label="A map" }',
};
const shelves = (used = true): Shelves => ({
  own: [
    template("refund-reasons.kdl", "Refund reasons", used ? 400 : null, "Why orders were refunded."),
    template("store-map.kdl", "Store map", used ? 100 : null),
    template("gift-cards.kdl", "Gift cards sold", null),
  ],
  ownProblem: null,
  projects: [
    {
      ...{ folder: SHOP, trusted: true, macros: [], tokens: [], problems: [] },
      templates: [
        template("late-orders-by-week.kdl", "Late orders by week", used ? 300 : null, "Late orders a day as bars."),
        template("how-an-order-ships.kdl", "How an order ships", used ? 200 : null),
      ],
    },
    {
      ...{ folder: "/work/shop-api", trusted: true, macros: [], tokens: [], problems: [] },
      templates: [template("failed-webhooks.kdl", "Failed webhooks", used ? 500 : null)],
    },
  ],
});
const folder: SessionFolder = { branch: "main", uncommitted: 0, files: [], earlier: 0, last: null };

function Held(props: Omit<HomeProps, "draft">) {
  return <Home {...props} draft={useHomeDraft()} />;
}

/** New session with a button that does what the Library's Use in a new session does, and no tiles of its own. */
function FromLibrary({ use, ...props }: Omit<HomeProps, "draft"> & { use: PickedTemplate }) {
  const draft = useHomeDraft();
  return (
    <>
      <button type="button" onClick={() => draft.startWith(use)}>
        From the Library
      </button>
      <Home {...props} draft={draft} templateTiles={false} />
    </>
  );
}

type Changes = Partial<Omit<HomeProps, "draft">> & { used?: boolean; fromLibrary?: PickedTemplate };

async function home(changes: Changes = {}) {
  const { used, fromLibrary, ...more } = changes;
  const templates = {
    list: vi.fn(async () => shelves(used)),
    read: vi.fn(async (at: TemplateRef) => SOURCES[at.file] ?? 'surface "s" { text "Hi" }'),
    used: vi.fn(async (_at: TemplateRef) => undefined),
    onChange: vi.fn((_fn: () => void) => () => undefined),
  };
  const onStart = vi.fn<HomeProps["onStart"]>(async () => undefined);
  const onOpenCloud = vi.fn<HomeProps["onOpenCloud"]>(async () => undefined);
  const props = {
    ...{ mac: false, lastFolder: null, recent, defaultModel: "Opus 5.5 · high", covered: false, busy: [] },
    pickFolder: vi.fn(async (): Promise<string | null> => null),
    readFolder: vi.fn(async (): Promise<SessionFolder> => folder),
    readFiles: vi.fn(async () => []),
    earlyStart: { set: () => undefined, onChange: () => () => undefined },
    onStart,
    onSchedule: vi.fn(async () => null),
    onOpenCloud,
    openPlans: vi.fn(async () => []),
    onRunPlan: vi.fn(async () => undefined),
    onNewPlan: vi.fn(),
    onReview: vi.fn(async () => undefined),
    onContinue: vi.fn(async () => undefined),
    onResume: vi.fn(),
    onLibrary: vi.fn(),
    templates,
    ...more,
  };
  render(fromLibrary ? <FromLibrary {...props} use={fromLibrary} /> : <Held {...props} />);
  await act(async () => undefined);
  return { onStart, onOpenCloud, templates, onLibrary: props.onLibrary };
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message Claude" });
const write = (value: string) => fireEvent.change(box(), { target: { value } });
const send = () => act(async () => void fireEvent.keyDown(box(), { key: "Enter" }));
const tiles = () => screen.findByRole("region", { name: "Start from a template" });
const tile = async (name: RegExp) => within(await tiles()).getByRole("button", { name });
const starter = () => screen.queryByRole("button", { name: /^Map this folder/ });
const text = (onStart: { mock: { calls: unknown[][] } }) =>
  (onStart.mock.calls[0]?.[1] as { text: string } | undefined)?.text;

describe("New session's templates", () => {
  it("shows the three used last where the starters stand, of the folder's project and your own", async () => {
    await home();
    const names = within(await tiles())
      .getAllByRole("button", { pressed: false })
      .map((b) => b.querySelector("strong")?.textContent);
    expect(names).toEqual(["Refund reasons", "Late orders by week", "How an order ships"]);
    expect((await tile(/^Refund reasons/)).textContent).toBe("Refund reasonsWhy orders were refunded.");
    expect(starter()).toBeNull();
    // Each is the surface itself, small.
    expect(await within(await tiles()).findByText("Late on Wednesday")).toBeTruthy();
  });

  it("counts every template the Library lists, another project's too, on a button that shows them all", async () => {
    const { onLibrary } = await home({ mac: true });
    const all = within(await tiles()).getByRole("button", { name: /^All 6 in the Library/ });
    expect(all.querySelector("kbd")?.textContent).toBe(keyText(DEFAULT_KEYS["window.library"], true));
    fireEvent.click(all);
    expect(onLibrary).toHaveBeenCalledOnce();
  });

  it("keeps the starters until a template has been used, and while Settings has New session offer none", async () => {
    await home({ used: false });
    await waitFor(() => expect(starter()).not.toBeNull());
    expect(screen.queryByRole("region", { name: "Start from a template" })).toBeNull();
    cleanup();
    const { templates } = await home({ templates: undefined });
    expect(starter()).not.toBeNull();
    expect(templates.list).not.toHaveBeenCalled();
  });

  it("puts the picked one on the message box, and the session starts from it with what was written", async () => {
    const { onStart, templates } = await home();
    const late = await tile(/^Late orders by week/);
    fireEvent.click(late);
    expect(late.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector(".kd-template-chip")?.textContent).toBe("Late orders by weektemplate×");
    // The template alone is something to send.
    expect(screen.getByRole<HTMLButtonElement>("button", { name: /^Send/ }).disabled).toBe(false);
    write("For week 52");
    await send();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(text(onStart)).toBe(
      [
        "Start a surface from my template “Late orders by week”.",
        "Its source is the file `.moonvane/surfaces/late-orders-by-week.kdl` in this folder: read it.",
        "Open it with `surface_open`, with an `id` of your own and this case's content. A `# $data:` line it begins with is example data, not this case's.",
        "",
        "For week 52",
      ].join("\n"),
    );
    expect(templates.used).toHaveBeenCalledExactlyOnceWith({
      ...{ shelf: "project", folder: SHOP, file: "late-orders-by-week.kdl" },
    });
  });

  it("starts from the one used in the Library, also while Settings has New session offer none", async () => {
    const own = { shelf: "own", file: "refund-reasons.kdl", name: "Refund reasons" } as const;
    const { onStart, templates } = await home({ fromLibrary: own });
    fireEvent.click(screen.getByRole("button", { name: "From the Library" }));
    expect(document.querySelector(".kd-template-chip")?.textContent).toBe("Refund reasonstemplate×");
    expect(screen.queryByRole("region", { name: "Start from a template" })).toBeNull();
    expect(starter()).not.toBeNull();
    expect(templates.list).not.toHaveBeenCalled();
    await send();
    expect(text(onStart)).toContain("Start a surface from my template “Refund reasons”.");
    expect(templates.used).toHaveBeenCalledExactlyOnceWith({ shelf: "own", file: "refund-reasons.kdl" });
  });

  it("starts in the project of the one used in the Library, unless a message is already written", async () => {
    const api = "/work/shop-api";
    const rates = { shelf: "project", folder: api, file: "rates.kdl", name: "Shipping rates" } as const;
    const folder = () => document.querySelector(".kd-home-folder")?.getAttribute("title");
    await home({ fromLibrary: rates });
    expect(folder()).toBe(SHOP);
    fireEvent.click(screen.getByRole("button", { name: "From the Library" }));
    expect(folder()).toBe(api);
    cleanup();
    // What is written was written for the folder it shows.
    await home({ fromLibrary: rates });
    write("Round the total");
    fireEvent.click(screen.getByRole("button", { name: "From the Library" }));
    expect(folder()).toBe(SHOP);
    expect(document.querySelector(".kd-template-chip")?.textContent).toBe("Shipping ratestemplate×");
  });

  it("starts the session also when the use can't be kept, and says that on its own", async () => {
    const { onStart, templates } = await home();
    templates.used.mockRejectedValue(new Error("The profile folder can't be written"));
    fireEvent.click(await tile(/^Refund reasons/));
    await send();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "The session started, but “Refund reasons” couldn't be marked as used: The profile folder can't be written",
    );
  });

  it("starts without it once its chip is removed, or its tile is picked again", async () => {
    const { onStart, templates } = await home();
    fireEvent.click(await tile(/^Refund reasons/));
    fireEvent.click(screen.getByRole("button", { name: "Start without Refund reasons" }));
    expect(document.querySelector(".kd-template-chip")).toBeNull();
    expect(document.activeElement).toBe(box());
    fireEvent.click(await tile(/^Refund reasons/));
    fireEvent.click(await tile(/^Refund reasons/));
    expect((await tile(/^Refund reasons/)).getAttribute("aria-pressed")).toBe("false");
    write("Round the total");
    await send();
    expect(text(onStart)).toBe("Round the total");
    expect(templates.used).not.toHaveBeenCalled();
  });

  it("sends a `!` line with a template as a message, and one of your own in it", async () => {
    const { onStart, templates } = await home();
    fireEvent.click(await tile(/^Refund reasons/));
    write("!important: only this month");
    await send();
    expect(text(onStart)).toContain(`Its source is below.\n\n\`\`\`kdl\n${SOURCES["refund-reasons.kdl"]}\n\`\`\``);
    expect(text(onStart)).toMatch(/\n\n!important: only this month$/);
    expect(templates.used).toHaveBeenCalledExactlyOnceWith({ shelf: "own", file: "refund-reasons.kdl" });
  });

  it("gives a new worktree the project's template in the message, whose folder may not have the file", async () => {
    const offer = { always: true, beside: [], brings: { names: [], more: 0 }, misses: { names: [], more: 0 } };
    const { onStart } = await home({ readFolder: async () => ({ ...folder, worktree: offer }) });
    fireEvent.click(await tile(/^Late orders by week/));
    await send();
    expect(onStart.mock.calls[0]?.[2]).toBe("worktree");
    expect(text(onStart)).toContain(`Its source is below.\n\n\`\`\`kdl\n${SOURCES["late-orders-by-week.kdl"]}\n\`\`\``);
  });

  it("keeps a scheduled session's template in its message, and counts the use once it is kept", async () => {
    const asks = { hooks: 1, mcpServers: 0, files: 1, unreadable: 0, fingerprint: "f1" };
    const onSchedule = vi.fn<HomeProps["onSchedule"]>(async () => asks);
    const { templates } = await home({ onSchedule });
    fireEvent.click(await tile(/^Late orders by week/));
    fireEvent.click(await screen.findByRole("button", { name: /^When it starts/ }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "When it starts" })).getByRole("button", { name: /^Every day/ }),
    );
    write("For last week");
    await send();
    expect(onSchedule.mock.calls[0]?.[0].message).toMatch(
      /^Start a surface from my template “Late orders by week”\.\n[\s\S]*\n\nFor last week$/,
    );
    // It asked about the folder's settings first, so nothing is kept yet.
    expect(templates.used).not.toHaveBeenCalled();
    onSchedule.mockResolvedValue(null);
    await send();
    expect(templates.used).toHaveBeenCalledTimes(1);
  });

  it("sends nothing of a template to claude.ai, and says how to go on", async () => {
    const readFolder = async () => ({ ...folder, cloud: { repository: "acme/shop-web", from: null } });
    const { onOpenCloud, templates } = await home({ readFolder });
    fireEvent.click(await tile(/^Refund reasons/));
    write("For this month");
    fireEvent.click(screen.getByRole("button", { name: /^Where it runs/ }));
    const menu = screen.getByRole("menu", { name: "Where it runs" });
    await within(menu).findByRole("menuitem", { name: /^Run in cloud/ });
    await act(async () => void fireEvent.keyDown(menu, { key: "4" }));
    await send();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "A cloud session can't start from a template. Take “Refund reasons” off the message first.",
    );
    expect(onOpenCloud).not.toHaveBeenCalled();
    expect(templates.used).not.toHaveBeenCalled();
    expect(box().value).toBe("For this month");
  });

  it("never runs a drawing with code for a tile's picture", async () => {
    // With no project, the map is among the three used last.
    const list = shelves();
    list.projects = [];
    await home({
      templates: {
        list: async () => list,
        read: async (at) => SOURCES[at.file] ?? "",
        used: async () => undefined,
        onChange: () => () => undefined,
      },
    });
    expect(
      await within(await tiles()).findByText(/A drawing with code\. It runs when you use the template/),
    ).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
  });
});

// @vitest-environment jsdom

import { type JsonObject, parseAndValidateSurface } from "@moonvane/dsl";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderInApp } from "../../helpers/surface-host.js";
import "../../helpers/setup-ui-sdk.js";
import type { SurfaceHost } from "../../../src/renderer/surface/host.js";
import { SaveTemplateButton } from "../../../src/renderer/surface/SaveTemplateButton.js";
import type { Shelves, Template, WorktreeShelf } from "../../../src/shared/templates.js";

afterEach(cleanup);

const CWD = "/work/shop-web";
const LATE = 'surface "late" title="Late orders last week" wait=false { chart type="bar" data=$data.days }';
const DAYS = { days: [{ day: "Wed", late: 9 }] };

const template = (file: string, name: string, more: Partial<Template> = {}): Template => ({
  file,
  name,
  when: null,
  told: true,
  used: null,
  changed: 1,
  problem: null,
  ...more,
});

/** The shelves of shop-web, a project whose kit is read, and your own. */
const shelves = (project: Template[], own: Template[] = []): Shelves => ({
  own,
  ownProblem: null,
  projects: [{ folder: CWD, trusted: true, templates: project, macros: [], tokens: [], problems: [] }],
});

function open(given: { dsl?: string; data?: JsonObject; listed?: Shelves | Error } = {}) {
  const { surface } = parseAndValidateSurface(given.dsl ?? LATE);
  if (!surface) throw new Error("The test's surface has an error");
  const saveTemplate = vi.fn<SurfaceHost["saveTemplate"]>(async (_cwd, _dsl, as) =>
    as?.shelf === "own" ? "/profile/library/late-orders-by-week.kdl" : ".moonvane/surfaces/late-orders-by-week.kdl",
  );
  const templates = {
    list: vi.fn(async () => {
      if (given.listed instanceof Error) throw given.listed;
      return given.listed ?? shelves([]);
    }),
    remove: vi.fn<SurfaceHost["templates"]["remove"]>(async () => undefined),
    tell: vi.fn<SurfaceHost["templates"]["tell"]>(async () => undefined),
  };
  renderInApp(<SaveTemplateButton cwd={CWD} surface={surface} data={given.data ?? DAYS} />, {
    saveTemplate,
    templates,
  });
  const sheet = () => fireEvent.click(screen.getByRole("button", { name: "Save as template" }));
  sheet();
  return { saveTemplate, templates, sheet };
}

const name = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Name" });
const when = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "When to use it" });
const save = () => screen.getByRole("button", { name: /^Save ?↵$/ });
const said = async () => (await screen.findByRole("status")).textContent;

describe("Save as template", () => {
  it("asks for a name, starting from the surface's title, when to use it and a shelf", async () => {
    const { saveTemplate } = open();
    expect(screen.getByRole("dialog", { name: "Save as template" })).toBeTruthy();
    expect(name().value).toBe("Late orders last week");
    expect(when().value).toBe("");
    expect(screen.getByRole("radio", { name: "shop-web" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.change(name(), { target: { value: "Late orders by week" } });
    fireEvent.change(when(), { target: { value: "Shipped and late orders a day as bars." } });
    fireEvent.click(save());
    expect(await said()).toBe("Saved as .moonvane/surfaces/late-orders-by-week.kdl.");
    expect(saveTemplate).toHaveBeenCalledWith(CWD, expect.any(String), {
      name: "Late orders by week",
      when: "Shipped and late orders a day as bars.",
      shelf: "project",
    });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("saves on your own shelf, with no line on when to use it when you wrote none", async () => {
    const { saveTemplate } = open();
    fireEvent.click(screen.getByRole("radio", { name: "Yours, in every project" }));
    fireEvent.click(save());
    expect(await said()).toBe("Saved as late-orders-by-week.kdl, with your own templates.");
    expect(saveTemplate.mock.calls[0]?.[2]).toEqual({ name: "Late orders last week", when: null, shelf: "own" });
  });

  it("leaves the surface's data out unless you keep it, and asks nothing of a surface without any", async () => {
    const first = open();
    const leaveOut = () => screen.getByRole("switch", { name: "Leave out its data" });
    expect(leaveOut().getAttribute("aria-checked")).toBe("true");
    fireEvent.click(save());
    await said();
    expect(first.saveTemplate.mock.calls[0]?.[1]).toBe(
      'surface "late" title="Late orders last week" wait=false {\n  chart type="bar" data=$data.days\n}\n',
    );
    first.sheet();
    fireEvent.click(leaveOut());
    fireEvent.click(save());
    await waitFor(() => expect(first.saveTemplate).toHaveBeenCalledTimes(2));
    expect(first.saveTemplate.mock.calls[1]?.[1]).toMatch(
      /^# \$data: \{"days":\[\{"day":"Wed","late":9\}\]\}\nsurface/,
    );
    cleanup();
    open({ dsl: 'surface "s" title="Steps" wait=false { text "Hi" }', data: {} });
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("saves with the keyboard alone, from either field, and Esc leaves without saving", async () => {
    const { saveTemplate, sheet } = open();
    await waitFor(() => expect(document.activeElement).toBe(name()));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(saveTemplate).not.toHaveBeenCalled();
    sheet();
    fireEvent.change(when(), { target: { value: "Late orders a day." } });
    // Shift+Enter is no save, and writes no second line either: the file has room for one.
    fireEvent.keyDown(when(), { key: "Enter", shiftKey: true });
    expect(saveTemplate).not.toHaveBeenCalled();
    fireEvent.keyDown(when(), { key: "Enter" });
    expect(await said()).toBe("Saved as .moonvane/surfaces/late-orders-by-week.kdl.");
    expect(saveTemplate.mock.calls[0]?.[2]).toMatchObject({ when: "Late orders a day." });
  });

  it("saves once, however often Enter is pressed while it saves", async () => {
    const { saveTemplate } = open();
    let done = (_path: string) => {};
    saveTemplate.mockImplementationOnce(() => new Promise((saved) => (done = saved)));
    fireEvent.submit(name());
    fireEvent.submit(name());
    expect(saveTemplate).toHaveBeenCalledTimes(1);
    await act(async () => done(".moonvane/surfaces/late-orders-last-week.kdl"));
    expect(await said()).toBe("Saved as .moonvane/surfaces/late-orders-last-week.kdl.");
  });

  it("says that a name is taken on the shelf, and saves a second one unless you pick the update", async () => {
    const there = template("late-orders-by-week.kdl", "Late orders by week", { when: "Late orders a day, as bars." });
    const { saveTemplate, templates } = open({ listed: shelves([there]) });
    expect(screen.queryByText(/has a template called/)).toBeNull();
    fireEvent.change(name(), { target: { value: " late orders  by week" } });
    expect(await screen.findByText("shop-web has a template called Late orders by week")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Keep both" }).getAttribute("aria-checked")).toBe("true");
    // What the one that is there says already stands, so an update keeps it.
    expect(when().value).toBe("Late orders a day, as bars.");
    expect(screen.getByText("This one's file gets a number. Nothing is written over.")).toBeTruthy();
    // Your own shelf has none of that name.
    fireEvent.click(screen.getByRole("radio", { name: "Yours, in every project" }));
    expect(screen.queryByText(/has a template called/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "shop-web" }));
    saveTemplate.mockResolvedValueOnce(".moonvane/surfaces/late-orders-by-week-2.kdl");
    fireEvent.click(save());
    expect(await said()).toBe("Saved as .moonvane/surfaces/late-orders-by-week-2.kdl.");
    expect(templates.remove).not.toHaveBeenCalled();
  });

  it("updates the template that is there: the old file goes to the trash first, and your choice for Claude stays", async () => {
    const there = template("late-orders-by-week.kdl", "Late orders by week", { told: false });
    const { saveTemplate, templates } = open({ listed: shelves([there]) });
    fireEvent.change(name(), { target: { value: "Late orders by week" } });
    fireEvent.click(await screen.findByRole("radio", { name: "Update it" }));
    expect(screen.getByText(/goes to the system's trash, where you can get it back/)).toBeTruthy();
    const order: string[] = [];
    templates.remove.mockImplementationOnce(async () => void order.push("trash"));
    saveTemplate.mockImplementationOnce(async () => {
      order.push("save");
      return ".moonvane/surfaces/late-orders-by-week.kdl";
    });
    fireEvent.click(screen.getByRole("button", { name: /^Update ?↵$/ }));
    expect(await said()).toBe(
      "Updated .moonvane/surfaces/late-orders-by-week.kdl. The one before is in the system's trash.",
    );
    expect(order).toEqual(["trash", "save"]);
    const at = { shelf: "project", folder: CWD, file: "late-orders-by-week.kdl" };
    expect(templates.remove).toHaveBeenCalledWith(at);
    expect(templates.tell).toHaveBeenCalledWith(at, false);
  });

  it("opens a surface it saved before on what it was saved as, with the update picked", async () => {
    const listed = shelves([], []);
    const { saveTemplate, templates, sheet } = open({ listed });
    fireEvent.change(name(), { target: { value: "Late orders by week" } });
    fireEvent.click(screen.getByRole("radio", { name: "Yours, in every project" }));
    fireEvent.click(save());
    await said();
    listed.own.push(template("late-orders-by-week.kdl", "Late orders by week"));
    sheet();
    expect(name().value).toBe("Late orders by week");
    expect((await screen.findByRole("radio", { name: "Update it" })).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Your own shelf has a template called Late orders by week")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Update ?↵$/ }));
    await waitFor(() => expect(saveTemplate).toHaveBeenCalledTimes(2));
    expect(templates.remove).toHaveBeenCalledWith({ shelf: "own", file: "late-orders-by-week.kdl" });
    // Claude was told of the old one, so nothing is to carry over.
    expect(templates.tell).not.toHaveBeenCalled();
  });

  it("stays open and says why when it couldn't save, and that the old one is in the trash when it is", async () => {
    const there = template("late-orders-last-week.kdl", "Late orders last week");
    const { saveTemplate, templates } = open({ listed: shelves([there]) });
    saveTemplate.mockRejectedValueOnce(new Error("The disk is full"));
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't save the template: The disk is full");
    fireEvent.click(screen.getByRole("radio", { name: "Update it" }));
    templates.remove.mockRejectedValueOnce(new Error("The trash is full"));
    fireEvent.click(screen.getByRole("button", { name: /^Update ?↵$/ }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe("Couldn't save the template: The trash is full"),
    );
    expect(saveTemplate).toHaveBeenCalledTimes(1);
    saveTemplate.mockRejectedValueOnce(new Error("The disk is full"));
    fireEvent.click(screen.getByRole("button", { name: /^Update ?↵$/ }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Couldn't save the template: The disk is full The one before is in the system's trash.",
      ),
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("offers no update in a project whose kit isn't read, and says when the shelves couldn't be listed", async () => {
    const untrusted: Shelves = {
      own: [],
      ownProblem: null,
      projects: [{ folder: CWD, trusted: false, templates: [], macros: [], tokens: [], problems: [] }],
    };
    const first = open({ listed: untrusted });
    await waitFor(() => expect(first.templates.list).toHaveBeenCalled());
    expect(screen.queryByText(/has a template called/)).toBeNull();
    cleanup();
    open({ listed: new Error("No such folder") });
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't read your templates: No such folder");
  });

  describe("in a worktree MoonVane made", () => {
    /** `templates` in the worktree the sheet saves in, made of the repository shop-web, which has none. */
    const inTree = (templates: Template[], branch: string | null = "late-orders"): Shelves => {
      const kit = { trusted: true, macros: [], tokens: [], problems: [] };
      const of = { repository: "/code/shop-web", checkout: "/code/shop-web", branch, shared: [], behind: [] };
      const worktree: WorktreeShelf = { ...kit, ...of, folder: CWD, templates };
      return { own: [], ownProblem: null, projects: [{ ...kit, folder: of.repository, templates: [] }], worktree };
    };
    const line = /Other shop-web sessions get it once/;

    it("names the shelf as the session's row does, and says who gets it and when", async () => {
      const { templates } = open({ listed: inTree([]) });
      expect(await screen.findByRole("radio", { name: "shop-web @ late-orders" })).toBeTruthy();
      expect(templates.list).toHaveBeenCalledWith(CWD);
      expect(screen.getByText("Other shop-web sessions get it once late-orders is merged.")).toBeTruthy();
      // Your own shelf is every session's at once.
      fireEvent.click(screen.getByRole("radio", { name: "Yours, in every project" }));
      expect(screen.queryByText(line)).toBeNull();
    });

    it("asks what to do with a name the branch has, and has the one there go to the trash first", async () => {
      const there = template("late-orders-last-week.kdl", "Late orders last week");
      const { saveTemplate, templates } = open({ listed: inTree([there]) });
      expect(await screen.findByText("late-orders has a template called Late orders last week")).toBeTruthy();
      expect(screen.getByRole("radio", { name: "Keep both" }).getAttribute("aria-checked")).toBe("true");
      fireEvent.click(screen.getByRole("radio", { name: "Update it" }));
      const order: string[] = [];
      templates.remove.mockImplementationOnce(async () => void order.push("trash"));
      saveTemplate.mockImplementationOnce(async () => {
        order.push("save");
        return ".moonvane/surfaces/late-orders-last-week.kdl";
      });
      fireEvent.click(screen.getByRole("button", { name: /^Update ?↵$/ }));
      expect(await said()).toBe(
        "Updated .moonvane/surfaces/late-orders-last-week.kdl. The one before is in the system's trash.",
      );
      expect(order).toEqual(["trash", "save"]);
      expect(templates.remove).toHaveBeenCalledWith({ shelf: "project", folder: CWD, file: there.file });
    });

    it("says it without a branch's name when the worktree is on none", async () => {
      open({ listed: inTree([template("late.kdl", "Late orders last week")], null) });
      expect(await screen.findByText("Other shop-web sessions get it once it is merged.")).toBeTruthy();
      expect(screen.getByRole("radio", { name: "shop-web" })).toBeTruthy();
      expect(screen.getByText("This worktree has a template called Late orders last week")).toBeTruthy();
    });
  });
});

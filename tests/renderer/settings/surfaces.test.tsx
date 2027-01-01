// @vitest-environment jsdom
import "../../helpers/setup-ui-sdk.js";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SETTINGS_START, settingsAt } from "../../../src/renderer/settings/place.js";
import { SettingsView } from "../../../src/renderer/settings/SettingsView.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";
import type { SettingsSnapshot } from "../../../src/shared/ipc.js";
import { keyText } from "../../../src/shared/key-map.js";
import { DEFAULT_SETTINGS } from "../../../src/shared/settings.js";
import type { Shelves, Template } from "../../../src/shared/templates.js";
import { bindKeys } from "../../helpers/bind-keys.js";

afterEach(cleanup);

const snapshot: SettingsSnapshot = {
  ...DEFAULT_SETTINGS,
  claude: { model: null, defaultMode: null, rules: { allow: [], ask: [], deny: [] } },
  file: "~/.config/moonvane/settings.json",
  launchAtLogin: false,
  keyMap: DEFAULT_KEYS,
  always: {},
  keysFile: "~/.config/moonvane/keys.json",
  libraryFolder: "~/.config/moonvane/library",
};

const template = (name: string): Template => ({
  ...{ file: `${name}.kdl`, name, when: null, told: true, changed: 1, used: null, problem: null },
});
const macros = [
  { name: "kpi", params: ["label", "value"] },
  { name: "note", params: [] },
];
const tokens = [
  { name: "late", value: "peach" },
  { name: "shipped", value: "mauve" },
  { name: "refund", value: "red" },
];
const shop = { folder: "/work/shop-web", trusted: true, macros, tokens, problems: [] };
const shelves: Shelves = {
  own: [template("two-options"), template("open-questions")],
  ownProblem: null,
  projects: [
    { ...shop, templates: [template("late-orders"), template("order-ships"), template("slowest-pages")] },
    { folder: "/work/shop-api", trusted: false, templates: [], macros: [], tokens: [], problems: [] },
  ],
};

/** Settings, opened on Surfaces. */
function View(props: Pick<Parameters<typeof SettingsView>[0], "onChange" | "onAction" | "library" | "onLibrary">) {
  const [at, setAt] = useState({ ...SETTINGS_START, ...settingsAt("Surfaces") });
  return (
    <SettingsView
      {...props}
      settings={snapshot}
      effort={null}
      onRemoveRule={vi.fn()}
      onRemoveAlways={vi.fn()}
      onPutAlways={vi.fn()}
      onForgetFolder={vi.fn()}
      onForgetTour={vi.fn()}
      accounts={null}
      servers={null}
      optOut={{
        repos: async () => [],
        neverRead: async () => undefined,
        readAgain: async () => undefined,
        pickRepoCheckout: async () => null,
        clearRepoCheckout: async () => undefined,
      }}
      server={null}
      phone={{
        onChange: () => () => undefined,
        look: async () => undefined,
        offer: async () => undefined,
        withdraw: async () => undefined,
        remove: async () => undefined,
        openTailscale: async () => undefined,
      }}
      keyBridge={{ bindKey: async () => undefined, listenForKey: async () => undefined }}
      projects={[]}
      onSetProject={vi.fn()}
      onAbout={vi.fn()}
      mac
      at={at}
      onAt={setAt}
      onBack={vi.fn()}
    />
  );
}

/** Opens it with shelves that `list` answers; `changed` is main telling of a change to them. */
function open(list: () => Promise<Shelves> = async () => shelves) {
  const onChange = vi.fn(async (_key: string, _value: string | null) => undefined);
  const onAction = vi.fn(async (_action: string) => undefined);
  const onLibrary = vi.fn();
  let changed = () => undefined as void;
  const library = {
    list,
    onChange: (fn: () => void) => {
      changed = fn;
      return () => undefined;
    },
  };
  render(<View onChange={onChange} onAction={onAction} library={library} onLibrary={onLibrary} />);
  return { onChange, onAction, onLibrary, changed: () => act(async () => changed()) };
}

const surfaces = () => within(screen.getByRole("region", { name: "Surfaces" }));
/** What a row says, by its label. */
const row = (label: string | RegExp) => surfaces().getByText(label).closest(".kd-settings-text")?.textContent;

describe("Settings › Surfaces", () => {
  it("counts what the shelves hold and whose the templates are, and names a project it couldn't count", async () => {
    open();
    expect(await surfaces().findByText("5 templates, 2 macros and 3 tokens")).toBeTruthy();
    expect(row(/^5 templates/)).toBe(
      "5 templates, 2 macros and 3 tokens" +
        "3 templates in shop-web, 2 of your own." +
        "Not counted, as trust isn't remembered there: shop-api.",
    );
  });

  it("opens the Library from the row that counts it, with the Library's key on the button", async () => {
    const { onLibrary } = open();
    const button = surfaces().getByRole("button", { name: /^Open the Library/ });
    expect(button.closest(".kd-settings-row")?.textContent).toContain("Templates, macros and tokens");
    expect(button.querySelector("kbd")?.textContent).toBe(keyText(DEFAULT_KEYS["window.library"], true));
    bindKeys({ "window.library": "F9" });
    expect(button.querySelector("kbd")?.textContent).toBe("F9");
    fireEvent.click(button);
    expect(onLibrary).toHaveBeenCalledOnce();
  });

  it("counts again when a template comes or goes, and says how the first one comes", async () => {
    const list = vi.fn(async (): Promise<Shelves> => ({ own: [], ownProblem: null, projects: [] }));
    const { changed } = open(list);
    expect(await surfaces().findByText("0 templates, 0 macros and 0 tokens")).toBeTruthy();
    expect(row(/^0 templates/)).toContain("Save as template, on a surface, makes the first.");
    list.mockResolvedValue({ own: [template("two-options")], ownProblem: null, projects: [] });
    await changed();
    expect(await surfaces().findByText("1 template, 0 macros and 0 tokens")).toBeTruthy();
    expect(row(/^1 template,/)).toContain("1 template of your own.");
  });

  it("says why the shelves, or your own, can't be read", async () => {
    open(async () => ({ ...shelves, ownProblem: "EACCES: permission denied" }));
    expect(await surfaces().findByText("Can't read your own templates: EACCES: permission denied")).toBeTruthy();
    cleanup();
    open(async () => Promise.reject(new Error("The profile folder is gone")));
    expect(await surfaces().findByText("Can't read the shelves: The profile folder is gone")).toBeTruthy();
  });

  it("says where your own templates are kept and opens that folder, or shows why it couldn't", async () => {
    const { onAction } = open();
    expect(row("Your own templates are kept in")).toContain("~/.config/moonvane/library");
    fireEvent.click(surfaces().getByRole("button", { name: "Open the folder" }));
    expect(onAction.mock.calls).toEqual([["openLibraryFolder"]]);
    onAction.mockRejectedValueOnce(new Error("Couldn't open the folder: no file manager"));
    fireEvent.click(surfaces().getByRole("button", { name: "Open the folder" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Couldn't open the folder: no file manager");
  });

  it("sets which templates Claude is told of, how many, the offer to save and New session's templates", async () => {
    const { onChange } = open();
    const picked = (name: string) => surfaces().getByRole("radio", { name }).getAttribute("aria-checked");
    expect([picked("Those switched on"), picked("20")]).toEqual(["true", "true"]);
    fireEvent.click(surfaces().getByRole("radio", { name: "All" }));
    fireEvent.click(surfaces().getByRole("radio", { name: "40" }));
    const offer = surfaces().getByRole("switch", { name: "Offer to save" });
    const under = surfaces().getByRole("switch", { name: "Templates under the message box" });
    expect([offer, under].map((s) => s.getAttribute("aria-checked"))).toEqual(["true", "true"]);
    fireEvent.click(offer);
    fireEvent.click(under);
    await waitFor(() =>
      expect(onChange.mock.calls).toEqual([
        ["templatesTold", "all"],
        ["templatesToldMost", "40"],
        ["offerToSaveTemplate", "off"],
        ["templatesOnNewSession", "off"],
      ]),
    );
  });

  it("stands after Sessions with its groups under it, and a search finds its rows and its Library", async () => {
    open();
    await surfaces().findByText(/^5 templates/);
    const nav = within(screen.getByRole("navigation", { name: "Settings sections" }));
    const names = nav.getAllByRole("button").map((b) => b.textContent);
    expect(names.slice(names.indexOf("Sessions"), names.indexOf("Needs you & alerts"))).toEqual([
      "Sessions",
      "Surfaces",
      "Library",
      "What Claude is told",
      "New session",
    ]);
    const search = screen.getByRole("searchbox", { name: "Search settings" });
    fireEvent.change(search, { target: { value: "open the folder" } });
    await waitFor(() => expect(surfaces().queryByText("At most")).toBeNull());
    expect(surfaces().getByRole("button", { name: "Open the folder" })).toBeTruthy();
    fireEvent.change(search, { target: { value: "offer to save" } });
    await waitFor(() => expect(surfaces().getByText("Offer to save")).toBeTruthy());
    expect(surfaces().queryByRole("button", { name: "Open the folder" })).toBeNull();
  });
});

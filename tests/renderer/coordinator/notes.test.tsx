// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clockTime } from "../../../src/renderer/clock.js";
import type { NoteDrafts } from "../../../src/renderer/coordinator/coordinator-tab.js";
import { NotesPage } from "../../../src/renderer/coordinator/Notes.js";
import type { FolderNotes, Note, RepositoryNotes } from "../../../src/shared/notes.js";
import { rightClick } from "../../helpers/right-click.js";
import "../../helpers/setup-ui-sdk.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";

const NOW = new Date(2026, 11, 23, 14).getTime();
const ELEVEN = new Date(2026, 11, 23, 11, 5).getTime();
const YESTERDAY = ELEVEN - 24 * 3_600_000;

afterEach(cleanup);

const note = (text: string, from: string | null = null, at: number | null = null): Note => ({
  ...{ id: `id of ${text}`, text, from, at },
});
const LOCKFILE = note("Make a new lockfile.", "#4220 Dependency upgrade", ELEVEN);
const MINUTES = note("It takes 4 minutes.", "#4211 Date filter", YESTERDAY);
const some: RepositoryNotes = {
  subjects: [
    { name: "Build and install", notes: [LOCKFILE] },
    { name: "Reports", notes: [note("Typed by hand."), MINUTES] },
  ],
  unread: [],
};
const none: RepositoryNotes = { subjects: [], unread: [] };

const WEB = "/work/shop-web";
const EMPTY: NoteDrafts = { added: null, edited: null };

/** The page, with the window keeping what you type. */
function Page({ source, from }: { source: Parameters<typeof NotesPage>[0]["source"]; from: Partial<NoteDrafts> }) {
  const [drafts, setDrafts] = useState<Record<string, NoteDrafts>>({ [WEB]: { ...EMPTY, ...from } });
  const onDraft = (folder: string, part: Partial<NoteDrafts>) =>
    setDrafts((all) => ({ ...all, [folder]: { ...(all[folder] ?? EMPTY), ...part } }));
  return <NotesPage {...{ source, drafts, onDraft }} id="co" now={NOW} />;
}
/** What main says of notes on shop-web alone, or as it is. */
const inWeb = (notes: RepositoryNotes | FolderNotes[]) => (Array.isArray(notes) ? notes : [{ folder: WEB, ...notes }]);

/** Draws the page of the coordinator in shop-web; `push` is main's next word on its notes. */
function show(first: RepositoryNotes | FolderNotes[] | Error, drafts: Partial<NoteDrafts> = {}) {
  let push: (notes: FolderNotes[]) => void = () => undefined;
  let last = first;
  const source = {
    on: vi.fn((_id: string, fn: (notes: FolderNotes[]) => void, onError: (err: Error) => void) => {
      push = fn;
      if (last instanceof Error) onError(last);
      else fn(inWeb(last));
      return () => undefined;
    }),
    add: vi.fn(async (_id: string, _folder: string, _subject: string, _text: string) => undefined),
    edit: vi.fn(async (_id: string, _folder: string, _note: string, text: string) => `id of ${text}`),
    remove: vi.fn(async (_id: string, _folder: string, _note: string) => undefined),
  };
  render(<Page source={source} from={drafts} />);
  return {
    ...source,
    push: (notes: RepositoryNotes) => act(() => push(inWeb(notes))),
    /** What the files say when they are read next. */
    onDisk: (notes: RepositoryNotes) => {
      last = notes;
    },
  };
}

const rows = (name: string) =>
  [...(screen.queryByRole("region", { name })?.querySelectorAll(".kd-surf-row") ?? [])].map((r) => r.textContent);
const NOTES = "Notes for shop-web";
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => act(async () => void fireEvent.click(button(name)));
const field = (name: string) =>
  screen.queryByRole<HTMLInputElement>(name === "Subject" ? "combobox" : "textbox", { name });
const type = (name: string, text: string) => fireEvent.change(field(name) as HTMLElement, { target: { value: text } });
const key = (name: string, at: Element | Window = window) => fireEvent.keyDown(at, { key: name });

describe("a note's right-click menu", () => {
  const row = (text: string) => screen.getByText(text).closest(".kd-surf-row") as Element;

  it("rewords and removes the note it opened on", async () => {
    const page = show(some);
    let menu = await rightClick(row("Typed by hand."), /^Typed by hand\.$/);
    expect(menu.rows).toEqual(["Edit", "Remove"]);
    await act(async () => menu.pick(/^Remove/));
    expect(page.remove).toHaveBeenCalledWith("co", WEB, "id of Typed by hand.");
    menu = await rightClick(row("It takes 4 minutes."), /^It takes/);
    menu.pick(/^Edit/);
    expect(field("Note")?.value).toBe("It takes 4 minutes.");
  });
});

describe("the notes on two repositories", () => {
  const API = "/work/shop-api";
  const twice = (): FolderNotes[] => [
    { folder: WEB, ...some },
    // A line that both have is a note of each, with the same id.
    { folder: API, subjects: [{ name: "Rates", notes: [LOCKFILE] }], unread: ["rates.md: no such file"] },
  ];

  it("stand apart, with an index each, and what can't be read by the repository it is of", () => {
    show(twice());
    expect(rows("Index for shop-web")).toEqual(["Build and install1 line", "Reports2 lines"]);
    expect(rows("Index for shop-api")).toEqual(["Rates1 line"]);
    expect(rows(NOTES)).toHaveLength(3);
    expect(rows("Notes for shop-api")).toEqual([expect.stringMatching(/^Make a new lockfile\./)]);
    expect(screen.getByRole("group", { name: "shop-api" }).textContent).toContain("rates.md: no such file");
    expect(screen.getByRole("group", { name: "shop-web" }).textContent).not.toContain("rates.md");
  });

  it("are written and removed each in its own, with the keys for the one you were in last", async () => {
    const page = show(twice());
    const theirs = within(screen.getByRole("region", { name: "Notes for shop-api" }));
    const remove = theirs.getByRole("button", { name: /^Remove/ });
    act(() => remove.focus());
    key("n", remove);
    expect(screen.getByRole("region", { name: "Notes for shop-api" }).contains(field("Note"))).toBe(true);
    type("Subject", "Rates");
    type("Note", "They are in cents.");
    await act(async () => void fireEvent.submit(field("Note")?.closest("form") as HTMLElement));
    expect(page.add).toHaveBeenCalledExactlyOnceWith("co", API, "Rates", "They are in cents.");
    await act(async () => void fireEvent.click(theirs.getByRole("button", { name: /^Remove/ })));
    expect(page.remove).toHaveBeenCalledExactlyOnceWith("co", API, LOCKFILE.id);
  });
});

describe("a coordinator's Notes", () => {
  it("counts each subject's lines and lists the notes, newest first, with where and when they are from", () => {
    show(some);
    expect(rows("Index")).toEqual(["Build and install1 line", "Reports2 lines"]);
    expect(rows(NOTES)).toEqual([
      `Make a new lockfile.from #4220 · ${clockTime(ELEVEN, NOW)}Remove`,
      `It takes 4 minutes.from #4211 · ${clockTime(YESTERDAY, NOW)}Remove`,
      "Typed by hand.from youRemove",
    ]);
  });

  it("says where notes come from while there are none, with nothing to edit", () => {
    show(none);
    expect(
      screen.getByText("No notes yet. The coordinator writes one when a session reports something it learned."),
    ).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Index" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(button(/^New note/)).toBeTruthy();
    // Nor does its key do anything.
    key("e");
    expect(field("Note")).toBeNull();
  });

  it("follows main, and reads the files again when you come back to the window", () => {
    const { push, onDisk } = show(none);
    push({ subjects: [{ name: "Reports", notes: [MINUTES] }], unread: [] });
    expect(rows("Index")).toEqual(["Reports1 line"]);
    onDisk(some);
    fireEvent.focus(window);
    expect(rows("Index")).toHaveLength(2);
  });

  it("says which file can't be read beside the others, or why none can", () => {
    show({ ...some, unread: ["/profile/old.md: not text"] });
    expect(screen.getByRole("alert").textContent).toContain("/profile/old.md: not text");
    expect(rows(NOTES)).toHaveLength(3);
    cleanup();
    show(new Error("no such folder"));
    expect(screen.getByRole("alert").textContent).toBe("Couldn't read the notes. no such folder");
    expect(screen.queryByRole("button", { name: /^New note/ })).toBeNull();
  });
});

describe("a note of yours", () => {
  it("is typed with N, its subject first, and saved with Enter from the note", async () => {
    const page = show(some);
    // A note you were on before isn't the one Edit takes after.
    act(() => button("Remove “It takes 4 minutes.”").focus());
    key("n");
    expect(document.activeElement).toBe(field("Subject"));
    expect([...document.querySelectorAll("option")].map((o) => o.value)).toEqual(["Build and install", "Reports"]);
    type("Subject", "Reports");
    type("Note", "Its fixtures are in UTC.");
    await act(async () => void key("Enter", field("Note") as Element));
    expect(page.add).toHaveBeenCalledExactlyOnceWith("co", WEB, "Reports", "Its fixtures are in UTC.");
    expect(field("Note")).toBeNull();
    expect(document.activeElement).toBe(button(/^New note/));
    key("e");
    expect(field("Note")?.value).toBe(LOCKFILE.text);
  });

  it.each(NEW_KEYS)("is typed or edited on its changed keys alone, such as %s, which the buttons show", (changed) => {
    for (const [id, was, name] of [
      ["notes.add", "N", "New note"],
      ["notes.edit", "E", "Edit"],
    ] as const) {
      bindKeys({ [id]: changed });
      show(some);
      expect(button(new RegExp(`^${name}`)).textContent).toBe(`${name}${keyText(changed, false)}`);
      pressKey(was, document.body, { mac: false });
      expect(field("Note")).toBeNull();
      pressKey(changed, document.body, { mac: false });
      expect(field("Note")).toBeTruthy();
      cleanup();
    }
  });

  it("stays with why when main refuses it, and goes with Discard", async () => {
    const page = show(none, { added: { subject: "Reports", text: "x" } });
    page.add.mockRejectedValueOnce(new Error("Reports has this note already."));
    await click(/^Save note/);
    expect(screen.getByRole("alert").textContent).toBe("Reports has this note already.");
    expect(document.activeElement).toBe(field("Note"));
    expect(field("Note")?.getAttribute("aria-invalid")).toBe("true");
    type("Note", "y");
    expect(screen.queryByRole("alert")).toBeNull();
    await click(/^New note/);
    expect(field("Note")?.value).toBe("y");
    await click("Discard");
    expect(field("Note")).toBeNull();
    expect(screen.getByText(/^No notes yet/)).toBeTruthy();
  });

  it("isn't sent twice while main saves it", async () => {
    const page = show(none, { added: { subject: "Reports", text: "x" } });
    let saved: () => void = () => undefined;
    page.add.mockReturnValueOnce(new Promise((resolve) => (saved = () => resolve(undefined))));
    await click(/^Save note/);
    await click(/^Save note/);
    expect(page.add).toHaveBeenCalledOnce();
    await act(async () => saved());
    expect(field("Note")).toBeNull();
  });
});

describe("a note that is there", () => {
  it("is reworded with E on it, or by a click on its words, and with E on none the newest", async () => {
    const page = show(some);
    act(() => button("Remove “It takes 4 minutes.”").focus());
    key("e");
    expect(document.activeElement).toBe(field("Note"));
    expect(field("Note")?.value).toBe("It takes 4 minutes.");
    expect(field("Note")?.selectionStart).toBe("It takes 4 minutes.".length);
    expect(field("Subject")).toBeNull();
    type("Note", "It takes 5 minutes.");
    await click(/^Save note/);
    expect(page.edit).toHaveBeenCalledExactlyOnceWith("co", WEB, MINUTES.id, "It takes 5 minutes.");
    expect(document.activeElement).toBe(button(/^Edit/));
    // It is another line now, and still the one you are on.
    page.push({ ...some, subjects: [{ name: "Reports", notes: [LOCKFILE, note("It takes 5 minutes.")] }] });
    key("e");
    expect(field("Note")?.value).toBe("It takes 5 minutes.");
    await click("Discard");
    page.push(some);
    await click(/^Typed by hand/);
    expect(field("Note")?.value).toBe("Typed by hand.");
    await click("Discard");
    cleanup();
    show(some);
    key("e");
    expect(field("Note")?.value).toBe(LOCKFILE.text);
  });

  it("keeps what you typed when you go for another, and when its line is gone", async () => {
    const page = show(some);
    await click(/^Make a new lockfile/);
    type("Note", "Half typed");
    await click(/^It takes 4 minutes/);
    expect(field("Note")?.value).toBe("Half typed");
    page.push(none);
    expect(field("Note")?.value).toBe("Half typed");
    page.edit.mockRejectedValueOnce(new Error("That note isn't there any more, or was changed since."));
    await click(/^Save note/);
    expect(screen.getByRole("alert").textContent).toMatch(/^That note isn't there any more/);
    expect(field("Note")?.value).toBe("Half typed");
  });

  it("is removed from its row, with focus off the next row's Remove, and said when it wasn't", async () => {
    const page = show(some);
    page.remove.mockRejectedValueOnce(new Error("main said no"));
    await click("Remove “Make a new lockfile.”");
    expect(page.remove).toHaveBeenCalledExactlyOnceWith("co", WEB, LOCKFILE.id);
    expect(document.activeElement).toBe(button(/^New note/));
    expect(screen.getByRole("alert").textContent).toContain("“Make a new lockfile.” is still there: main said no");
    await click("Remove “Typed by hand.”");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

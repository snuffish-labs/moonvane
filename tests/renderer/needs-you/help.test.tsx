// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { NeedsYou } from "../../../src/renderer/needs-you/NeedsYou.js";
import { NEEDS_YOU_START } from "../../../src/renderer/needs-you/place.js";
import type { Waiting } from "../../../src/shared/cards.js";
import { mentionEntry } from "../../../src/shared/entries.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { pressKey } from "../../helpers/press-key.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const question: Waiting = {
  sessionId: "3",
  since: 0,
  card: {
    id: "q",
    kind: "question",
    questions: [
      {
        question: "Which page first?",
        header: "Page",
        multiSelect: false,
        options: [{ label: "Home", description: "" }],
      },
    ],
  },
};
const approval: Waiting = {
  sessionId: "2",
  since: 0,
  card: { id: "a", kind: "approval", tool: "Bash", detail: "ls", rule: null },
};

const mention = mentionEntry({
  ...{ organization: "shop", project: "Payments", id: 9012, type: "Bug", title: "Retry", comments: [] },
  ...{ waits: "you", with: { name: "Anna L." }, url: "https://dev.azure.com/shop", mention: "new" },
  comment: { id: 7, author: { name: "Anna L." }, text: "Which?", created: "2026-12-16T10:00:00Z" },
});

type Props = ComponentProps<typeof NeedsYou>;

function View(props: Partial<Props>) {
  const [at, setAt] = useState(NEEDS_YOU_START);
  const no = () => undefined;
  return (
    <NeedsYou
      {...{ queue: [question, approval], sending: [], said: "", earlier: [], buildsTrouble: null, now: 0 }}
      {...{ go: no, answer: no, undo: no, onHandOff: no, onNewSession: no, onFix: no, onNotNow: no, onReopen: no }}
      {...{ onOpenComment: no, onOpenMentioned: no, onOpenCloud: no, about: () => null, repositoryOf: () => null }}
      {...{ mac: true, wrap: false, sessionName: String, picture: async () => "", at, onAt: setAt }}
      around={async () => ({ before: [], after: [] })}
      {...props}
    />
  );
}

const box = () => document.querySelector(".kd-help-box");
const title = () => box()?.querySelector("h3")?.textContent;
const marks = () => screen.queryAllByRole("button", { name: /^Help: / });
const foot = () => [...document.querySelectorAll(".kd-keys-bar-hints > span")].map((h) => h.textContent);

/** Turns help on with its key; its marks are read with the first press. */
async function helpOn() {
  pressKey("Shift+F1");
  await screen.findByRole("note", { name: "What waits here" });
}

describe("help on Needs you", () => {
  it("shows no mark until ⇧F1, then one on each part, with the first one's box open", async () => {
    render(<View />);
    expect(marks()).toEqual([]);
    await helpOn();
    expect(marks().map((m) => m.getAttribute("aria-label"))).toEqual([
      "Help: What waits here",
      "Help: Show one kind",
      "Help: What your sessions ask",
      "Help: Answer a card",
    ]);
    expect(document.activeElement).toBe(marks()[0]);
    expect(foot()).toEqual(["⇥next part", "↵read more", "Gopen the guide ↗", "Escdone"]);
  });

  it("goes from part to part with ⇥ and ⇧⇥, round the ends, and leaves the filter as it is", async () => {
    render(<View />);
    await helpOn();
    const seen = [title()];
    for (const key of ["Tab", "Tab", "Tab", "Tab", "Shift+Tab"]) {
      pressKey(key);
      seen.push(title());
    }
    expect(seen).toEqual([
      ...["What waits here", "Show one kind", "What your sessions ask", "Answer a card"],
      ...["What waits here", "Answer a card"],
    ]);
    expect(screen.getByRole("radio", { name: "All 2" }).getAttribute("aria-checked")).toBe("true");
  });

  it("says how the open card is answered, with the keys as they are bound", async () => {
    bindKeys({ "question.recommended": "Shift+Q" });
    render(<View />);
    await helpOn();
    pressKey("Shift+Tab");
    expect(box()?.textContent).toContain("Pick an option with 1–9, or ⇧Q for the one Claude recommends.");
    pressKey("J");
    expect(box()?.textContent).toContain("answer with the buttons under it");
  });

  it("grows to the guide's section with ↵ and folds again, without opening the card's session", async () => {
    const go = vi.fn();
    render(<View go={go} />);
    await helpOn();
    pressKey("Shift+Tab");
    pressKey("Enter");
    expect(await screen.findByText(/For an approval, read the command/)).toBeTruthy();
    expect(foot()).toContain("↵read less");
    pressKey("Enter");
    expect(screen.queryByText(/For an approval, read the command/)).toBeNull();
    expect(go).not.toHaveBeenCalled();
  });

  it("opens the part's section on the docs site with G", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    render(<View />);
    await helpOn();
    pressKey("Shift+Tab");
    pressKey("G");
    const url = "https://snuffish-labs.github.io/moonvane/guide/answer-from-needs-you.html#answer-a-card";
    expect(open).toHaveBeenCalledWith(url, "_blank", "noopener");
    expect(screen.getByRole("link", { name: /^Guide/ }).getAttribute("href")).toBe(url);
  });

  it("puts the focus in the grown section, so the arrows scroll it, and goes through its links before the next part", async () => {
    render(<View queue={[mention]} />);
    await helpOn();
    pressKey("Shift+Tab");
    pressKey("Enter");
    const link = await screen.findByRole("link", { name: "track its repository" });
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "From the guide" }));
    pressKey("Tab");
    pressKey("Tab");
    expect(document.activeElement).toBe(link);
    expect(link.getAttribute("href")).toContain("/moonvane/guide/change-settings.html#track-github-repositories");
    pressKey("Tab");
    expect(title()).toBe("What waits here");
  });

  it("leaves G G to a list that has the focus", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    render(<View />);
    await helpOn();
    const list = document.createElement("div");
    list.dataset.navList = ".row";
    const row = list.appendChild(document.createElement("button"));
    document.body.append(list);
    row.focus();
    pressKey("G");
    expect(open).not.toHaveBeenCalled();
    list.remove();
  });

  it("takes another key once it is changed", async () => {
    bindKeys({ "window.help": "Shift+F2" });
    render(<View />);
    pressKey("Shift+F1");
    expect(foot()).not.toContain("Escdone");
    pressKey("Shift+F2");
    expect(foot()).toContain("Escdone");
  });

  it("offers no key for a box that is gone while you write", async () => {
    const { rerender } = render(<View queue={[question]} />);
    await helpOn();
    pressKey("Shift+Tab");
    // A field outside the view, as the card's own goes with it.
    const field = document.body.appendChild(document.createElement("textarea"));
    field.focus();
    rerender(<View queue={[]} />);
    expect([box(), foot()]).toEqual([null, ["⇥next part", "Escdone"]]);
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it("ends with Esc, gives the focus back, and lets the view have its keys again", async () => {
    const go = vi.fn();
    render(<View go={go} />);
    const card = document.querySelector<HTMLElement>(".kd-needs-open");
    card?.focus();
    await helpOn();
    pressKey("Escape");
    expect([box(), marks()]).toEqual([null, []]);
    expect(document.activeElement).toBe(card);
    pressKey("Enter");
    expect(go).toHaveBeenCalled();
  });

  it("keeps its keys out of a text field", async () => {
    render(<View />);
    await helpOn();
    const field = screen.getByRole("textbox");
    field.focus();
    pressKey("G", field);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(title()).toBe("What waits here");
    expect(foot()).toContain("↵read more");
  });

  it("goes on at the first part when the open one's part leaves", async () => {
    const { rerender } = render(<View />);
    await helpOn();
    pressKey("Shift+Tab");
    rerender(<View queue={[]} />);
    expect(title()).toBe("What waits here");
  });

  it("turns on and off with the button at the foot, also with nothing waiting", async () => {
    render(<View queue={[]} />);
    const button = screen.getByRole("button", { name: "⇧F1help" });
    fireEvent.click(button);
    await screen.findByRole("note", { name: "What waits here" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(box()).toBeNull();
  });

  it("has a group's own section where the group says it all, with no second mark on its card", async () => {
    render(<View queue={[mention]} />);
    await helpOn();
    expect(marks().at(-1)?.getAttribute("aria-label")).toBe("Help: Someone mentioned you");
  });

  it("goes off when the view goes", async () => {
    const { unmount } = render(<View />);
    await helpOn();
    unmount();
    render(<View />);
    expect(marks()).toEqual([]);
  });
});

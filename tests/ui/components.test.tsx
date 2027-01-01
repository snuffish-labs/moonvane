// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Button } from "../../src/ui/components/Button.js";
import { KeysFooter } from "../../src/ui/components/KeysFooter.js";
import { QuestionCard } from "../../src/ui/components/QuestionCard.js";
import { StatusPill } from "../../src/ui/components/StatusPill.js";
import { StatusRing } from "../../src/ui/components/StatusRing.js";

afterEach(cleanup);

const options = [
  { label: "Tokens first (recommended)", description: "Start with the theme" },
  { label: "Spark first" },
];

function question(props: Partial<Parameters<typeof QuestionCard>[0]> = {}) {
  const onAnswer = vi.fn();
  render(
    <QuestionCard session="kladler" question="Where to start?" options={options} onAnswer={onAnswer} {...props} />,
  );
  return { onAnswer, answer: () => screen.getByRole("button", { name: /Answer/ }) };
}

describe("QuestionCard", () => {
  it("preselects nothing, so Answer waits for a choice", () => {
    const { answer, onAnswer } = question();
    expect(screen.getAllByRole("radio").every((r) => !(r as HTMLInputElement).checked)).toBe(true);
    expect(answer()).toHaveProperty("disabled", true);
    fireEvent.click(answer());
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it("answers with the chosen option, by click or ⌘↵", () => {
    const { answer, onAnswer } = question();
    fireEvent.click(screen.getByLabelText(/Spark first/));
    fireEvent.click(answer());
    expect(onAnswer).toHaveBeenLastCalledWith(["Spark first"]);
    fireEvent.keyDown(screen.getByLabelText(/Spark first/), { key: "Enter", metaKey: true });
    expect(onAnswer).toHaveBeenCalledTimes(2);
  });

  it("collects several options when multiSelect, and drops one clicked twice", () => {
    const { answer, onAnswer } = question({ multiSelect: true });
    for (const label of [/Tokens first/, /Spark first/, /Tokens first/, /Tokens first/]) {
      fireEvent.click(screen.getByLabelText(label));
    }
    fireEvent.click(answer());
    expect(onAnswer).toHaveBeenCalledWith(["Spark first", "Tokens first (recommended)"]);
  });

  it("collapses to the chosen label once answered", () => {
    question({ answered: "Spark first" });
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getByText("Spark first")).toBeDefined();
  });

  it("lets you mix two or more options on a single-choice question with optional guidance", () => {
    const { onAnswer } = question({ other: true, keys: true });
    expect(screen.getByRole("button", { name: /Mix answers/ }).getAttribute("aria-pressed")).toBe("false");
    fireEvent.keyDown(window, { key: "m" });
    expect(screen.getByRole("button", { name: /Mixing answers/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    const submit = () => screen.getByRole<HTMLButtonElement>("button", { name: /Ask for a mix/ });
    expect(submit().disabled).toBe(true);
    fireEvent.keyDown(window, { key: "1" });
    expect(submit().disabled).toBe(true);
    fireEvent.keyDown(window, { key: "2" });
    expect(submit().disabled).toBe(false);
    expect(submit().textContent).toContain("Ask for a mix (2)");
    fireEvent.change(screen.getByLabelText("What to take from each"), {
      target: { value: "Tokens colors with Spark motion" },
    });
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onAnswer).toHaveBeenCalledWith([
      "Mix these options and propose new choices that combine them: Tokens first (recommended) + Spark first. Notes: Tokens colors with Spark motion",
    ]);
  });

  it("hides Mix answers on multi-select questions and single-option questions", () => {
    question({ multiSelect: true });
    expect(screen.queryByRole("button", { name: /Mix answers/ })).toBeNull();
    cleanup();
    question({ options: [{ label: "Only one" }] });
    expect(screen.queryByRole("button", { name: /Mix answers/ })).toBeNull();
  });
});

describe("QuestionCard in the chat", () => {
  it("in Needs you, picks by number or ⇧R and answers on ⌘↵ from anywhere in the window", () => {
    const { onAnswer } = question({ keys: true });
    expect(screen.getByLabelText(/Spark first/).closest("label")?.textContent).toContain("2");
    fireEvent.keyDown(window, { key: "2" });
    expect(screen.getByLabelText(/Spark first/)).toHaveProperty("checked", true);
    fireEvent.keyDown(window, { key: "R", shiftKey: true });
    expect(screen.getByLabelText(/Tokens first/)).toHaveProperty("checked", true);
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    expect(onAnswer).toHaveBeenCalledWith(["Tokens first (recommended)"]);
  });

  it("in Needs you, leaves the numbers to a menu that is open", () => {
    render(<div role="menu" />);
    question({ keys: true });
    fireEvent.keyDown(window, { key: "2" });
    expect(screen.getByLabelText(/Spark first/)).toHaveProperty("checked", false);
  });

  it("answers on Ctrl+↵ inside the card too, as Linux and Windows press it", () => {
    const { onAnswer } = question({ keys: true });
    fireEvent.click(screen.getByLabelText(/Spark first/));
    fireEvent.keyDown(screen.getByLabelText(/Spark first/), { key: "Enter", ctrlKey: true });
    expect(onAnswer.mock.calls).toEqual([[["Spark first"]]]);
  });

  it("in Needs you, still takes a number with an option focused", () => {
    question({ keys: true });
    fireEvent.click(screen.getByLabelText(/Tokens first/));
    fireEvent.keyDown(screen.getByLabelText(/Tokens first/), { key: "2" });
    expect(screen.getByLabelText(/Spark first/)).toHaveProperty("checked", true);
  });

  it("takes no keys from the window in the chat, or as text in a field", () => {
    const { onAnswer } = question({ other: true });
    fireEvent.keyDown(window, { key: "1" });
    expect(screen.getByLabelText(/Tokens first/)).toHaveProperty("checked", false);
    cleanup();
    const inNeedsYou = question({ keys: true, other: true });
    fireEvent.keyDown(screen.getByLabelText("Other answer"), { key: "1" });
    expect(screen.getByLabelText(/Tokens first/)).toHaveProperty("checked", false);
    // ⌘↵ inside the card is the card's own: it answers once.
    fireEvent.click(screen.getByLabelText(/Spark first/));
    fireEvent.keyDown(screen.getByLabelText(/Spark first/), { key: "Enter", metaKey: true });
    expect([onAnswer.mock.calls, inNeedsYou.onAnswer.mock.calls]).toEqual([[], [[["Spark first"]]]]);
  });

  it("answers with the Other text alone once it is filled", () => {
    const { answer, onAnswer } = question({ other: true });
    fireEvent.click(screen.getByLabelText(/Spark first/));
    fireEvent.change(screen.getByLabelText("Other answer"), { target: { value: "  Both at once " } });
    fireEvent.click(answer());
    expect(onAnswer).toHaveBeenCalledWith(["Both at once"]);
  });
});

describe("Button", () => {
  it("shows its shortcut as a key chip, as the last child", () => {
    const html = renderToStaticMarkup(
      <Button variant="primary" kbd="⌘↵">
        Answer
      </Button>,
    );
    expect(html).toMatch(/Answer<kbd class="kd-kbd">⌘↵<\/kbd><\/button>$/);
  });
});

describe("status marks", () => {
  it("draws each ring state as its own shape, so it reads without colour", () => {
    const shapes = (["idle", "waiting", "working", "done"] as const).map((state) =>
      renderToStaticMarkup(<StatusRing state={state} size={14} />).replace(/data-state="\w+"/, ""),
    );
    expect(new Set(shapes).size).toBe(4);
  });

  it("runs the picked working spinner at every size", () => {
    for (const size of [12, 14, 16] as const) {
      expect(renderToStaticMarkup(<StatusRing state="working" size={size} />)).toContain('data-spinner="working"');
    }
  });

  it("gives an error pill ✗ and a word instead of a ring", () => {
    const html = renderToStaticMarkup(<StatusPill state="error" />);
    expect(html).toContain("✗");
    expect(html).toContain("stopped");
    expect(html).not.toContain("kd-ring");
    expect(renderToStaticMarkup(<StatusPill state="waiting" count={2} />)).toContain("waiting 2");
  });
});

describe("KeysFooter", () => {
  it("renders hints with Kbd chips and right-aligned [?] all keys", () => {
    const html = renderToStaticMarkup(
      <KeysFooter
        className="kd-work-foot"
        hints={[
          [["J", "K"], "next, previous"],
          [["↵"], "open"],
        ]}
      />,
    );
    expect(html).toContain('class="kd-keys-bar kd-work-foot"');
    expect(html).toContain("kd-keys-bar-hints");
    expect(html).toContain("next, previous");
    expect(html).toContain("kd-keys-bar-all");
    expect(html).toContain("all keys");
    expect(html).toContain("<kbd");
  });
});

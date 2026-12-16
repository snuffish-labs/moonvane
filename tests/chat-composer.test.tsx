// @vitest-environment jsdom
import type { SlashCommandInfo } from "@kladler/core/protocol";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./setup-ui-sdk.js";
import { Composer, matchCommands } from "../src/renderer/chat/Composer.js";
import { insideOpenFence } from "../src/renderer/chat/fences.js";

afterEach(cleanup);

const command = (name: string, description = ""): SlashCommandInfo => ({ name, description, argumentHint: "" });
const commands = [command("review", "Review the diff"), command("compact"), command("code-review"), command("init")];

function Box({ history = [], start = "" }: { history?: string[]; start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <Composer
      value={value}
      onChange={setValue}
      onSend={sent}
      onEscape={escaped}
      disabled={false}
      commands={commands}
      history={history}
    />
  );
}
const sent = vi.fn();
const escaped = vi.fn();
afterEach(() => {
  sent.mockReset();
  escaped.mockReset();
});

const box = () => screen.getByLabelText("Message Claude") as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const key = (k: string, mods: Partial<Record<"shiftKey" | "ctrlKey" | "metaKey", boolean>> = {}) =>
  fireEvent.keyDown(box(), { key: k, ...mods });

describe("matchCommands", () => {
  it("lists prefix matches before the rest, and only for a /token at the start", () => {
    expect(matchCommands("/re", commands).map((c) => c.name)).toEqual(["review", "code-review"]);
    expect(matchCommands("/", commands)).toHaveLength(4);
    expect(matchCommands("hi /re", commands)).toEqual([]);
  });
});

describe("insideOpenFence", () => {
  it("is true until a bare fence at least as long closes the block", () => {
    expect(insideOpenFence("Look:\n```ts\nconst a")).toBe(true);
    expect(insideOpenFence("```ts\na\n```")).toBe(false);
    expect(insideOpenFence("````\n```\n")).toBe(true);
  });
});

describe("Composer", () => {
  it("sends on Enter, and not when the box is empty", () => {
    render(<Box />);
    key("Enter");
    expect(sent).not.toHaveBeenCalled();
    type("Hello");
    key("Enter");
    expect(sent).toHaveBeenCalledWith("Hello");
  });

  it("adds a line on Shift+Enter, ⌘/Ctrl+Enter and Enter inside an open ``` block", () => {
    render(<Box />);
    type("one");
    key("Enter", { shiftKey: true });
    key("Enter", { ctrlKey: true });
    expect(box().value).toBe("one\n");
    type("```ts\nconst a = 1;");
    box().setSelectionRange(box().value.length, box().value.length);
    key("Enter");
    expect(sent).not.toHaveBeenCalled();
  });

  it("stops the turn on Escape", () => {
    render(<Box />);
    key("Escape");
    expect(escaped).toHaveBeenCalledOnce();
  });

  it("steps back through sent messages with Arrow Up and returns to the draft with Arrow Down", async () => {
    render(<Box history={["first", "second"]} />);
    type("draft");
    box().setSelectionRange(0, 0);
    key("ArrowUp");
    expect(box().value).toBe("second");
    key("ArrowUp");
    expect(box().value).toBe("first");
    key("ArrowDown");
    key("ArrowDown");
    await act(() => new Promise(requestAnimationFrame));
    expect(box().value).toBe("draft");
  });

  it("says when a ! line runs in the shell", () => {
    render(<Box start="! ls" />);
    expect(screen.getByText(/Shell mode/)).toBeTruthy();
  });
  // The slash menu's keys need a real browser: tests/visual/gallery.visual.test.ts types in the gallery's box.
});

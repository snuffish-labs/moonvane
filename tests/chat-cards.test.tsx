// @vitest-environment jsdom
import type { ApprovalCard } from "@kladler/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Approval, FolderTrust } from "../src/renderer/chat/Cards.js";

afterEach(cleanup);

const bash: ApprovalCard = { id: "a", kind: "approval", tool: "Bash", detail: "npm test", rule: "Bash(npm test)" };
const button = (name: string) => screen.getByRole("button", { name });

describe("Approval", () => {
  it("shows the tool and its input, and allows it", () => {
    const onAnswer = vi.fn();
    render(<Approval card={bash} onAnswer={onAnswer} />);
    expect(screen.getByRole("region", { name: "Approve Bash?" })).toBeTruthy();
    expect(screen.getByText("npm test")).toBeTruthy();
    fireEvent.click(button("Allow"));
    expect(onAnswer).toHaveBeenCalledWith({ decision: "allow" });
  });

  it("offers Always only with a rule to save", () => {
    const onAnswer = vi.fn();
    const { rerender } = render(<Approval card={bash} onAnswer={onAnswer} />);
    expect(screen.getByText("Bash(npm test)")).toBeTruthy();
    fireEvent.click(button("Always"));
    expect(onAnswer).toHaveBeenCalledWith({ decision: "always" });
    rerender(<Approval card={{ ...bash, rule: null }} onAnswer={onAnswer} />);
    expect(screen.queryByRole("button", { name: "Always" })).toBeNull();
  });

  it("denies with a note, sent by Enter or Deny, and Back returns to the choices", () => {
    const onAnswer = vi.fn();
    render(<Approval card={bash} onAnswer={onAnswer} />);
    fireEvent.click(button("Deny…"));
    const note = screen.getByLabelText("Why, or what to do instead");
    expect(document.activeElement).toBe(note);
    fireEvent.change(note, { target: { value: "run the unit tests only" } });
    fireEvent.keyDown(note, { key: "Enter" });
    expect(onAnswer).toHaveBeenLastCalledWith({ decision: "deny", note: "run the unit tests only" });
    fireEvent.click(button("Deny"));
    expect(onAnswer).toHaveBeenCalledTimes(2);
    fireEvent.click(button("Back"));
    expect(button("Allow")).toBeTruthy();
  });
});

describe("FolderTrust", () => {
  it("trusts the folder or loads the user's settings only", () => {
    const onAnswer = vi.fn();
    render(<FolderTrust card={{ id: "t", kind: "trust", cwd: "/r" }} onAnswer={onAnswer} />);
    expect(screen.getByText("/r")).toBeTruthy();
    fireEvent.click(button("User settings only"));
    expect(onAnswer).toHaveBeenLastCalledWith(false);
    fireEvent.click(button("Trust"));
    expect(onAnswer).toHaveBeenLastCalledWith(true);
  });
});

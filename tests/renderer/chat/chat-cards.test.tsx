// @vitest-environment jsdom
import type { ApprovalCard, QuestionCard } from "@moonvane/core/protocol";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Approval, CompactHold, FolderTrust, Question } from "../../../src/renderer/chat/Cards.js";

afterEach(cleanup);

const bash: ApprovalCard = { id: "a", kind: "approval", tool: "Bash", detail: "npm test", rule: "Bash(npm test)" };
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("Approval", () => {
  it("shows the tool and its input, and allows it", () => {
    const onAnswer = vi.fn();
    render(<Approval card={bash} onAnswer={onAnswer} />);
    expect(screen.getByRole("region", { name: "Approve Bash?" })).toBeTruthy();
    expect(screen.getByText("npm test")).toBeTruthy();
    fireEvent.click(button("Allow"));
    expect(onAnswer).toHaveBeenCalledWith({ decision: "allow" });
  });

  it("shows Claude's description above the command when present, and omits it when absent", () => {
    const { container, rerender } = render(<Approval card={bash} onAnswer={vi.fn()} />);
    expect(container.querySelector(".kd-card-why")).toBeNull();
    rerender(<Approval card={{ ...bash, description: "Run the unit tests" }} onAnswer={vi.fn()} />);
    const why = container.querySelector(".kd-card-why");
    const cmd = container.querySelector(".kd-card-detail");
    expect(why?.textContent).toBe("Run the unit tests");
    expect(cmd?.textContent).toBe("npm test");
    expect(why && cmd ? Boolean(why.compareDocumentPosition(cmd) & Node.DOCUMENT_POSITION_FOLLOWING) : false).toBe(
      true,
    );
  });

  it("shows the change an edit asks for in place of its path, and a long one whole once you ask (E)", () => {
    const line = (n: number) => ({ kind: "add" as const, text: `line ${n}`, n });
    const change = {
      ...{ path: "src/cart/vat.ts", isNew: false },
      lines: [{ kind: "del" as const, text: "old", n: 1 }, ...Array.from({ length: 13 }, (_, i) => line(i + 1))],
    };
    const card = { ...bash, tool: "Edit", detail: "/work/src/cart/vat.ts", change };
    render(<Approval card={card} onAnswer={vi.fn()} keys />);
    const shown = screen.getByRole("region", { name: "Edit vat.ts?" });
    expect(screen.getByRole("figure").textContent).toMatch(/^src\/cart\/vat\.ts\+13−1/);
    expect(shown.textContent).toContain("Out: old");
    expect(shown.textContent).toContain("In: line 11");
    expect(shown.textContent).not.toContain("line 13");
    expect(button(/^Show all 14 lines/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "e" });
    expect(shown.textContent).toContain("line 13");
    expect(screen.queryByRole("button", { name: /^Show all/ })).toBeNull();
  });

  it("names the app Claude wants to use, and says so when that app can run commands", () => {
    const app = { id: "com.apple.calculator", name: "Calculator" };
    const card = { ...bash, tool: "mcp__moonvane-other-apps__open_other_app", detail: app.id, app };
    const { rerender } = render(<Approval card={card} onAnswer={vi.fn()} mac />);
    const shown = screen.getByRole("region", { name: "Let Claude use Calculator?" });
    expect(shown.textContent).toContain("com.apple.calculator");
    expect(shown.textContent).toContain("⌃⌥⎋ stops it");
    expect(shown.textContent).not.toContain("run commands");
    const terminal = { id: "com.apple.Terminal", name: "Terminal", runsCommands: true as const };
    rerender(<Approval card={{ ...card, app: terminal }} onAnswer={vi.fn()} mac={false} />);
    const other = screen.getByRole("region", { name: "Let Claude use Terminal?" }).textContent;
    expect(other).toContain("This app can run commands");
    expect(other).toContain("Ctrl+Alt+. stops it");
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

  it("picks how wide Always goes, from the start the narrowest pattern where it would cover one command alone", () => {
    const wider = [
      { key: "a", text: "gh api graphql *" },
      { key: "b", text: "gh api *" },
    ];
    const onAnswer = vi.fn();
    const card = { ...bash, rule: "gh api graphql -f query=x", wider };
    render(<Approval card={{ ...card, exact: true }} onAnswer={onAnswer} />);
    const picked = () => screen.getAllByRole("radio").map((r) => r.getAttribute("aria-checked") === "true");
    expect(picked()).toEqual([false, true, false]);
    fireEvent.click(button("Always"));
    expect(onAnswer).toHaveBeenLastCalledWith({ decision: "always", wider: "a" });
    fireEvent.click(screen.getByRole("radio", { name: "Only this" }));
    fireEvent.click(button("Always"));
    expect(onAnswer).toHaveBeenLastCalledWith({ decision: "always" });
    cleanup();
    render(<Approval card={card} onAnswer={onAnswer} />);
    expect(picked()).toEqual([true, false, false]);
  });

  it("says how long Always holds, and doesn't repeat a whole call", () => {
    const { container, rerender } = render(<Approval card={bash} onAnswer={vi.fn()} />);
    const said = () => container.querySelector(".kd-card-note")?.textContent;
    expect(said()).toBe("Always allows Bash(npm test) in this repository, until you remove it in Settings.");
    rerender(<Approval card={{ ...bash, untilQuit: true, inFolder: true }} onAnswer={vi.fn()} />);
    expect(said()).toBe("Always allows Bash(npm test) in this folder, until you quit MoonVane.");
    rerender(<Approval card={{ ...bash, rule: "cat <<EOF\nOne\nEOF", exact: true }} onAnswer={vi.fn()} />);
    expect(said()).toBe("Always allows exactly this in this repository, until you remove it in Settings.");
    // Wider kinds are said in full, however long.
    const wide = Array.from({ length: 12 }, (_, i) => `Bash(npm run build:part-${i} *)`).join(", ");
    rerender(<Approval card={{ ...bash, rule: wide }} onAnswer={vi.fn()} />);
    expect(said()).toContain(wide);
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
  const settings = {
    files: [".claude/settings.json", ".mcp.json"],
    hooks: [{ event: "PreToolUse", matcher: "Bash", command: "./check.sh" }],
    mcpServers: [{ name: "db", run: "npx db-mcp" }],
    unreadable: [".claude/settings.local.json: Unexpected token"],
  };

  it("shows what the folder would load, and trusts it or loads the user's settings only", () => {
    const onAnswer = vi.fn();
    render(<FolderTrust card={{ id: "t", kind: "trust", cwd: "/r", settings }} onAnswer={onAnswer} />);
    expect(screen.getByText("/r")).toBeTruthy();
    expect(screen.getByText("./check.sh")).toBeTruthy();
    expect(screen.getByText("PreToolUse · Bash")).toBeTruthy();
    expect(screen.getByText("npx db-mcp")).toBeTruthy();
    expect(screen.getByText(".mcp.json")).toBeTruthy();
    expect(screen.getByText(/Couldn't read \.claude\/settings\.local\.json/)).toBeTruthy();
    fireEvent.click(button("User settings only"));
    expect(onAnswer).toHaveBeenLastCalledWith({ trusted: false });
    fireEvent.click(button(/^Trust and load/));
    expect(onAnswer).toHaveBeenLastCalledWith({ trusted: true });
  });

  it("asks to remember the folder only when its box is ticked", () => {
    const onAnswer = vi.fn();
    render(<FolderTrust card={{ id: "t", kind: "trust", cwd: "/r", settings }} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Remember for this folder, until its settings change" }));
    fireEvent.keyDown(button("User settings only"), { key: "Enter", metaKey: true });
    expect(onAnswer).toHaveBeenLastCalledWith({ trusted: true, remember: true });
  });

  it("remembers the whole repository in a worktree MoonVane made of it, and says so on the box", () => {
    const onAnswer = vi.fn();
    render(
      <FolderTrust
        card={{ id: "t", kind: "trust", cwd: "/trees/a", settings, worktreeOf: "shop-web" }}
        onAnswer={onAnswer}
      />,
    );
    expect(screen.getByText("/trees/a")).toBeTruthy();
    const name = "Remember for shop-web and its worktrees, until its settings change";
    fireEvent.click(screen.getByRole("checkbox", { name }));
    fireEvent.click(button(/^Trust and load/));
    expect(onAnswer).toHaveBeenLastCalledWith({ trusted: true, remember: true });
  });

  it("offers nothing to remember where an answer is for the session alone", () => {
    render(<FolderTrust card={{ id: "t", kind: "trust", cwd: "/r", settings, once: true }} onAnswer={vi.fn()} />);
    expect(button(/^Trust and load/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("trusts on ⌘↵ only while focus is in the card", () => {
    const onAnswer = vi.fn();
    render(<FolderTrust card={{ id: "t", kind: "trust", cwd: "/r", settings }} onAnswer={onAnswer} />);
    fireEvent.keyDown(document.body, { key: "Enter", metaKey: true });
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.keyDown(button("User settings only"), { key: "Enter", metaKey: true });
    expect(onAnswer).toHaveBeenCalledWith({ trusted: true });
  });

  it("notes that trusting carries across all phases when the session runs a plan (PL7)", () => {
    const onAnswer = vi.fn();
    const { rerender } = render(
      <FolderTrust card={{ id: "t", kind: "trust", cwd: "/r", settings }} onAnswer={onAnswer} />,
    );
    expect(screen.queryByText(/Trusting here carries across all phases of this plan/)).toBeNull();
    rerender(<FolderTrust card={{ id: "t", kind: "trust", cwd: "/r", settings }} onAnswer={onAnswer} inPlan />);
    expect(screen.getByText(/Trusting here carries across all phases of this plan/)).toBeTruthy();
  });
});

const asked: QuestionCard = {
  id: "q",
  kind: "question",
  questions: [
    {
      question: "Which layout?",
      header: "Layout",
      multiSelect: false,
      options: [
        { label: "Queue", description: "A Needs you list", preview: "<p>Queue</p>" },
        { label: "Tabs", description: "Sessions as tabs" },
      ],
    },
    {
      question: "Which parts?",
      header: "Parts",
      multiSelect: true,
      options: [
        { label: "Sidebar", description: "" },
        { label: "Palette", description: "" },
      ],
    },
  ],
};

describe("Question", () => {
  it("asks one question at a time and sends every answer after the last", () => {
    const onAnswer = vi.fn();
    render(<Question card={asked} onAnswer={onAnswer} />);
    expect(screen.getByText(/Layout · 1 of 2/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/Queue/));
    fireEvent.click(screen.getByRole("button", { name: /Answer/ }));
    expect(onAnswer).not.toHaveBeenCalled();
    expect(screen.getByText(/Parts · 2 of 2/)).toBeTruthy();
    // The new step starts with nothing picked.
    expect(screen.getByRole("button", { name: /Answer/ })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByLabelText(/Sidebar/));
    fireEvent.click(screen.getByLabelText(/Palette/));
    fireEvent.click(screen.getByRole("button", { name: /Answer/ }));
    expect(onAnswer).toHaveBeenCalledWith({
      answers: { "Which layout?": "Queue", "Which parts?": "Sidebar, Palette" },
    });
  });

  it("reaches the last step even when two questions say the same", () => {
    const onAnswer = vi.fn();
    const twice = asked.questions.map((q) => ({ ...q, question: "Same?" }));
    render(<Question card={{ ...asked, questions: twice }} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByLabelText(/Queue/));
    fireEvent.click(screen.getByRole("button", { name: /Answer/ }));
    fireEvent.click(screen.getByLabelText(/Sidebar/));
    fireEvent.click(screen.getByRole("button", { name: /Answer/ }));
    expect(onAnswer).toHaveBeenCalledOnce();
  });

  it("takes the user's own words over the picks, sent by Enter", () => {
    const onAnswer = vi.fn();
    render(<Question card={{ ...asked, questions: asked.questions.slice(0, 1) }} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByLabelText(/Tabs/));
    const other = screen.getByLabelText("Other answer");
    fireEvent.change(other, { target: { value: "Board, but smaller" } });
    fireEvent.keyDown(other, { key: "Enter" });
    expect(onAnswer).toHaveBeenCalledWith({ answers: { "Which layout?": "Board, but smaller" } });
  });

  it("frames an option's preview with no permissions, no scripts and no network", () => {
    render(<Question card={asked} onAnswer={vi.fn()} />);
    const frame = screen.getByTitle("Preview: Queue") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("default-src 'none'");
    expect(frame.getAttribute("srcdoc")).toContain("<p>Queue</p>");
  });
});

describe("CompactHold", () => {
  it("leaves Write handoff to its caller, and answers Compact & continue itself", () => {
    const onAnswer = vi.fn();
    const onHandOff = vi.fn();
    render(<CompactHold onAnswer={onAnswer} onHandOff={onHandOff} />);
    expect(screen.getByText(/paused before compacting/i)).toBeTruthy();
    fireEvent.click(button("Write handoff"));
    expect(onHandOff).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(button("Compact & continue"));
    expect(onAnswer).toHaveBeenLastCalledWith({ compact: true });
  });
});

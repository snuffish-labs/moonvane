// @vitest-environment jsdom
import { parseAndValidateSurface } from "@moonvane/dsl";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

const MOCKUP_DSL = `
surface "sidebar-header" title="Sidebar Header" slot=stage wait=true {
  recommend "b" confidence=medium why="Matches Review density." cost="Hides count until hover."
  state { filter="all", menuOpen=false }
  tokens { --density "1" }

  options layout=columns mixable=true {
    option "a" title="Two-row header" {
      frame kit=kladler width=360 {
        part "top" { bar { text id="a-title" "Two-row title" role=heading editable=true } }
        part "meta" { badge "3 active" tone=accent }
      }
    }
    option "b" title="Single compact bar" recommended=true {
      frame kit=kladler width=360 {
        part "top" {
          bar density=compact {
            text id="b-title" "Workspaces" role=heading editable=true
            tabs bind=$ui.filter items=["all", "waiting"]
            spacer
            button label="More" variant=ghost on-click=toggle($ui.menuOpen)
          }
        }
        part "meta" { badge "Compact meta" tone=ok }
        when "$ui.menuOpen" {
          popover {
            row title="New workspace" kbd="⌘N"
          }
        }
        when "$ui.filter == 'waiting'" {
          text "Filtered to waiting" role=muted
        }
      }
    }
  }
  matrix criteria=["Clarity"] scale=5
}
`;

describe("SurfaceRenderer", () => {
  it("sets the paths in a sentence in the code font, and leaves words, products and web addresses alone", () => {
    const marked = (text: string) => {
      const { container } = render(<SurfaceRenderer dsl={`surface "p" title="P" { text ${JSON.stringify(text)} }`} />);
      expect(container.querySelector(".kd-surf-text")?.textContent).toBe(text);
      return [...container.querySelectorAll(".kd-surf-path")].map((p) => p.textContent);
    };
    expect(marked("Handlers in src/api/orders.ts keep ../x.js, scripts/ and settings.md.")).toEqual([
      "src/api/orders.ts",
      "../x.js",
      "scripts/",
      "settings.md",
    ]);
    expect(marked("Node.js and/or a 1/2 share, see https://example.com/a.js or me@example.com. Done.")).toEqual([]);
  });

  it("keeps an emoji at the end of a linked title whole", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`surface "l" title="L" wait=false {
          list { row title="Ship it 👩‍🚀" href="https://example.com/1" }
        }`}
      />,
    );
    expect(container.querySelector(".kd-surf-row-last")?.textContent).toBe("👩‍🚀");
    expect(screen.getByRole("link").textContent).toContain("Ship it 👩‍🚀");
  });

  it("gives a warning a triangle, and what waits a clock", () => {
    const { container } = render(
      <SurfaceRenderer dsl={'surface "b" title="B" wait=false {\n  badge "warn"\n  badge "queued"\n}'} />,
    );
    const glyphs = [...container.querySelectorAll(".kd-surf-badge > svg")].map((svg) => svg.getAttribute("class"));
    expect(glyphs[0]).toContain("lucide-triangle-alert");
    expect(glyphs[1]).toContain("lucide-clock");
  });

  it("counts and marks changed lines that start with -- or ++, and not a file's head", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={'surface "d" title="D" wait=false {\n  diff value=$data.d\n}'}
        data={{ d: "--- a/q.sql\n+++ b/q.sql\n@@ -1,2 +1,2 @@\n--- old index\n+++i;\n x" }}
      />,
    );
    expect(container.querySelector(".kd-surf-code-counts")?.textContent).toBe("+1 −1");
    const kinds = [...container.querySelectorAll<HTMLElement>(".kd-surf-code-line")].map((l) => l.dataset.diffLine);
    expect(kinds).toEqual(["ctx", "ctx", "hunk", "del", "add", "ctx"]);
  });

  it("takes one line of a file's head as a head too, as in a diff written by hand or half written", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={'surface "d" title="D" wait=false {\n  diff value=$data.d\n}'}
        data={{ d: "+++ b/new.ts\n@@ -0,0 +1 @@\n+const a = 1;" }}
      />,
    );
    expect(container.querySelector(".kd-surf-code-counts")?.textContent).toBe("+1 −0");
  });

  it("makes room for the longest line number in every row of a block", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={'surface "d" title="D" wait=false {\n  diff value=$data.d\n  code value=$data.d\n}'}
        data={{ d: "@@ -1200,2 +1200,2 @@\n-old\n+new\n x" }}
      />,
    );
    const room = [...container.querySelectorAll<HTMLElement>("pre > code")].map((c) =>
      c.style.getPropertyValue("--gutter-number"),
    );
    expect(room).toEqual(["4ch", ""]);
  });

  it("keeps the mark of a comment on a diff without hunk heads after Comment mode", () => {
    render(
      <SurfaceRenderer
        dsl={'surface "d" title="D" wait=true {\n  diff id="d1" value=$data.d\n}'}
        data={{ d: "-old\n+new" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Comment/ }));
    fireEvent.click(screen.getByRole("button", { name: "Comment on diff line 1" }));
    fireEvent.change(screen.getByLabelText("Comment note for d1:1"), { target: { value: "Why?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Comment/, pressed: true }));
    expect(screen.getByRole("button", { name: "Comment on diff line 1" }).title).toBe("Why?");
    expect(screen.queryByRole("button", { name: "Comment on diff line 2" })).toBeNull();
  });

  describe("open questions", () => {
    const ASKS = `surface "q" title="Q" wait=false {
      list id="open" {
        row id="q-tests" icon="help-circle" title="1. Mirror src/ under tests/?" subtitle="Recommend mirroring."
        row id="q-names" icon="circle-question-mark" title="2. Drop the prefixes?" badge="waiting" { button "See them" on-click=open-file("a.ts") }
      }
    }`;
    const button = (name: string) => screen.getByRole("button", { name });
    const field = (name: string) => screen.getByRole("textbox", { name });

    it("takes an answer where each stands, and sends it as a comment on its row", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer dsl={ASKS} onReply={onReply} />);
      expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "1Mirror src/ under tests/?Recommend mirroring.Answer",
        "2Drop the prefixes?waitingSee themAnswer",
      ]);
      fireEvent.click(button("Answer: Mirror src/ under tests/?"));
      const answer = field("Your answer: Mirror src/ under tests/?");
      expect(document.activeElement).toBe(answer);
      fireEvent.change(answer, { target: { value: "Mirror them" } });
      fireEvent.keyDown(answer, { key: "Enter" });
      expect(screen.queryByRole("textbox", { name: /^Your answer/ })).toBeNull();
      expect(screen.getByText("Mirror them")).toBeTruthy();
      expect(document.activeElement).toBe(button("Change your answer: Mirror src/ under tests/?"));
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "q-tests", note: "Mirror them" }]);
    });

    it("gives Claude's own answer with one press, or takes another", () => {
      const onReply = vi.fn();
      const picks = ASKS.replace("subtitle=", 'recommend="Mirror it, as tests/main/." subtitle=');
      render(<SurfaceRenderer dsl={picks} onReply={onReply} />);
      expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "1Mirror src/ under tests/?Claude recommends Mirror it, as tests/main/.Recommend mirroring.Do thatSay something else",
        "2Drop the prefixes?waitingSee themAnswer",
      ]);
      expect(button("2 questions for you")).toBeTruthy();
      fireEvent.click(button("Do that: Mirror src/ under tests/?"));
      expect(button("1 question for you")).toBeTruthy();
      expect(document.activeElement).toBe(button("Change your answer: Mirror src/ under tests/?"));
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "q-tests", note: "Mirror it, as tests/main/." }]);
    });

    it("opens an empty field for another answer than Claude's", () => {
      render(<SurfaceRenderer dsl={ASKS.replace("subtitle=", 'recommend="Mirror it" subtitle=')} />);
      fireEvent.click(button("Say something else: Mirror src/ under tests/?"));
      const answer = field("Your answer: Mirror src/ under tests/?") as HTMLTextAreaElement;
      expect([document.activeElement, answer.value]).toEqual([answer, ""]);
      fireEvent.keyDown(answer, { key: "Enter" });
      expect(document.activeElement).toBe(button("Say something else: Mirror src/ under tests/?"));
    });

    it("shows Claude's answer without the buttons in a read-only surface", () => {
      render(<SurfaceRenderer dsl={ASKS.replace("subtitle=", 'recommend="Mirror it" subtitle=')} readOnly />);
      expect(screen.getByText("Claude recommends")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Do that/ })).toBeNull();
    });

    it("counts those without an answer in the header, and goes to the next of them, also in a closed disclosure", () => {
      const { container } = render(
        <SurfaceRenderer
          dsl={`surface "q" title="Q" { disclosure title="More" { ${ASKS.split("wait=false {")[1]} }`}
        />,
      );
      fireEvent.click(button("2 questions for you"));
      expect(container.querySelector("details")?.open).toBe(true);
      expect(document.activeElement).toBe(button("Answer: Mirror src/ under tests/?"));
      const answer = (title: string) => {
        fireEvent.click(button(`Answer: ${title}`));
        fireEvent.change(field(`Your answer: ${title}`), { target: { value: "Yes" } });
        fireEvent.keyDown(field(`Your answer: ${title}`), { key: "Escape" });
      };
      answer("Mirror src/ under tests/?");
      fireEvent.click(button("1 question for you"));
      expect(document.activeElement).toBe(button("Answer: Drop the prefixes?"));
      answer("Drop the prefixes?");
      expect(screen.getByText("All answered")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /for you/ })).toBeNull();
    });

    it("keeps Shift+Enter for a new line and ⌘↵ for Send", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer dsl={ASKS} onReply={onReply} />);
      fireEvent.click(button("Answer: Drop the prefixes?"));
      const answer = field("Your answer: Drop the prefixes?");
      fireEvent.change(answer, { target: { value: "No" } });
      fireEvent.keyDown(answer, { key: "Enter", shiftKey: true });
      expect(field("Your answer: Drop the prefixes?")).toBe(answer);
      fireEvent.keyDown(answer, { key: "Enter", metaKey: true });
      expect(onReply).toHaveBeenCalledTimes(1);
    });

    it("keeps a field you leave open, so nothing moves under a press on another button", () => {
      render(<SurfaceRenderer dsl={ASKS} />);
      fireEvent.click(button("Answer: Drop the prefixes?"));
      const answer = field("Your answer: Drop the prefixes?");
      fireEvent.blur(answer);
      expect(field("Your answer: Drop the prefixes?")).toBe(answer);
    });

    it("doesn't show an answer on the previous revision, whose question can be another", () => {
      const previousSurface = parseAndValidateSurface(ASKS.replace("Mirror src/", "Move src/")).surface;
      render(<SurfaceRenderer dsl={ASKS} previousSurface={previousSurface} />);
      fireEvent.click(button("Answer: Mirror src/ under tests/?"));
      fireEvent.change(field("Your answer: Mirror src/ under tests/?"), { target: { value: "Mirror them" } });
      fireEvent.click(button("Previous"));
      expect(screen.getByText(/^Move/)).toBeTruthy();
      expect(screen.queryByText("Mirror them")).toBeNull();
      fireEvent.click(button("Current"));
      expect(screen.getByDisplayValue("Mirror them")).toBeTruthy();
    });

    it("takes no answers until the surface is open, also once all of it is written", () => {
      const { rerender } = render(<SurfaceRenderer dsl={ASKS} streaming />);
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
      expect(screen.queryByRole("button", { name: /^Answer|for you/ })).toBeNull();
      rerender(<SurfaceRenderer dsl={ASKS} />);
      expect(button("2 questions for you")).toBeTruthy();
    });

    it("takes an icon with or without quotes", () => {
      render(<SurfaceRenderer dsl={ASKS.replaceAll('"help-circle"', "help-circle")} />);
      expect(button("2 questions for you")).toBeTruthy();
    });

    it("counts only the questions a combined preview draws", () => {
      const option = (id: string) => `option "${id}" title="${id}" {
        list {
          row id="q-${id}" icon=help-circle title="Is ${id} ready?"
        }
        part "steps" { text "All at once." }
      }`;
      render(
        <SurfaceRenderer
          dsl={`surface "m" title="M" wait=true {
            options mixable=true {
              ${option("a")}
              ${option("b")}
            }
          }`}
        />,
      );
      expect(button("2 questions for you")).toBeTruthy();
      fireEvent.click(button("Show combined"));
      expect(button("1 question for you")).toBeTruthy();
    });

    it("has no fields and no count in a read-only surface", () => {
      render(<SurfaceRenderer dsl={ASKS} readOnly />);
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
      expect(screen.queryByRole("button", { name: /^Answer|for you/ })).toBeNull();
    });

    it("leaves a mockup's rows, a loop's, a mixed list's and rows that do something as rows", () => {
      const row = (id: string, more = "") => `row id="${id}" icon="help-circle" title="${id}" ${more}`;
      render(
        <SurfaceRenderer
          data={{ faq: ["a", "b"] }}
          dsl={`surface "q" title="Q" {
            frame { list { ${row("mock")} } }
            each in=$data.faq { list { ${row("loop")} } }
            list {
              ${row("mixed")}
              row title="Done"
            }
            list { ${row("acts", 'on-click=open-file("a.ts")')} }
            when "false" { list { ${row("hidden")} } }
          }`}
        />,
      );
      expect(screen.queryByRole("listitem")).toBeNull();
      expect(screen.queryByRole("button", { name: /^Answer|for you/ })).toBeNull();
      expect(screen.getAllByText("loop")).toHaveLength(2);
    });
  });

  it("gives a badge the tone its word has when Claude gave none, and a glyph beside the colour", () => {
    render(
      <SurfaceRenderer
        dsl={`surface "p" title="P" { hstack { badge "passed"\n badge "failed" tone=warn\n badge "draft" } list { row title="CI" badge="Failed" } }`}
      />,
    );
    const looks = (word: string) => {
      const badge = screen.getByText(word);
      return [badge.getAttribute("data-tone"), badge.querySelector("svg") !== null];
    };
    expect(looks("passed")).toEqual(["ok", true]);
    expect(looks("failed")).toEqual(["warn", true]);
    expect(looks("draft")).toEqual([null, false]);
    expect(looks("Failed")).toEqual(["danger", true]);
  });

  it("says why a table has no rows when its data is an error", () => {
    const dsl = 'surface "t" title="T" { table id="pulls" from=$data.pulls cols=["Title"] empty="No pull requests" }';
    const { container, rerender } = render(
      <SurfaceRenderer dsl={dsl} data={{ pulls: { error: "GitHub answered 403. Sign in again." } }} />,
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("Couldn't read these rows. GitHub answered 403. Sign in again.");
    expect(container.querySelector('[data-node-id="pulls"]')).toBe(alert);
    for (const pulls of [[], { error: " " }, { total: 0 }]) {
      rerender(<SurfaceRenderer dsl={dsl} data={{ pulls }} />);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("No pull requests")).toBeTruthy();
    }
  });

  it("keeps a row's own control out of what the row does", () => {
    const onAction = vi.fn();
    const row = 'row title="Deploy" on-click=emit("open") { button label="Stop" on-click=emit("stop") }';
    render(<SurfaceRenderer dsl={`surface "p" title="P" { list { ${row} } }`} onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Deploy" }));
    expect(onAction.mock.calls.map(([name]) => name)).toEqual(["stop", "open"]);
  });

  it("runs local $ui prototype interactivity (tabs, toggle, when) without calling the agent", () => {
    const onAction = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onAction={onAction} />);

    expect(screen.queryByText("New workspace")).toBeNull();
    expect(screen.queryByText("Filtered to waiting")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByText("New workspace")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "waiting" }));
    expect(screen.getByText("Filtered to waiting")).toBeTruthy();
    expect(onAction).not.toHaveBeenCalled();
  });

  it("collects picks, mix-and-match preview, copy edits, node comments, tokens, scores, and serializes a reply", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onReply={onReply} />);

    // Pick option B via radio button.
    fireEvent.click(screen.getByRole("radio", { name: /Single compact bar/ }));

    // Mix part `meta` from option A and preview combined AST.
    fireEvent.change(screen.getByLabelText("Option for meta"), { target: { value: "a" } });
    fireEvent.click(screen.getByRole("button", { name: "Show combined" }));
    expect(screen.getByText("Combined preview")).toBeTruthy();
    expect(screen.getByText("3 active")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show options" }));

    // Edit copy inline in Edit mode.
    fireEvent.click(screen.getByRole("button", { name: "Edit copy" }));
    fireEvent.change(screen.getByLabelText("Edit b-title"), { target: { value: "Sessions" } });

    // Attach a @node-id comment in Comment mode.
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Comment on b-title" }));
    fireEvent.change(screen.getByLabelText("Comment note for b-title"), { target: { value: "Keep it short" } });

    // Override a design token.
    fireEvent.click(screen.getByRole("button", { name: "Tokens" }));
    fireEvent.change(screen.getByLabelText("Token --density"), { target: { value: "0.75" } });

    // Score option B on Clarity and add a footer note.
    fireEvent.change(screen.getByLabelText("Score Single compact bar on Clarity"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Note to Claude"), { target: { value: "Looks great" } });

    fireEvent.click(screen.getByRole("button", { name: /Send/ }));

    expect(onReply).toHaveBeenCalledTimes(1);
    const [reply, dslText] = onReply.mock.calls[0]!;
    expect(reply).toEqual({
      surfaceId: "sidebar-header",
      pick: ["b"],
      mix: { meta: "a" },
      scores: { b: { Clarity: 5 } },
      edits: [{ target: "b-title", before: "Workspaces", after: "Sessions" }],
      comments: [{ target: "b-title", note: "Keep it short" }],
      tokens: { "--density": "0.75" },
      note: "Looks great",
    });
    expect(dslText).toContain('reply "sidebar-header" {');
    expect(dslText).toContain('edit @b-title "Workspaces" -> "Sessions"');
    expect(dslText).toContain('comment @b-title "Keep it short"');
  });

  describe("a matrix with Claude's starting scores", () => {
    const dsl = MOCKUP_DSL.replace(
      'criteria=["Clarity"] scale=5',
      'criteria=["Clarity", "Density"] scale=5 scores=$data.scores',
    );
    const score = (label: string) => screen.getByLabelText(`Score ${label}`) as HTMLSelectElement;
    const sentScores = (onReply: ReturnType<typeof vi.fn>) => {
      fireEvent.click(screen.getByRole("button", { name: /Send/ }));
      return onReply.mock.calls[0]![0].scores;
    };

    it("shows them, and sends only the ones the user changed", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer dsl={dsl} data={{ scores: { a: [4, 2], b: [3, 5] } }} onReply={onReply} />);
      expect(score("Two-row header on Clarity").value).toBe("4");
      expect(score("Single compact bar on Density").value).toBe("5");

      fireEvent.change(score("Two-row header on Clarity"), { target: { value: "1" } });
      fireEvent.change(score("Two-row header on Density"), { target: { value: "0" } });
      fireEvent.change(score("Single compact bar on Clarity"), { target: { value: "2" } });
      fireEvent.change(score("Single compact bar on Clarity"), { target: { value: "3" } });
      expect(sentScores(onReply)).toEqual({ a: { Clarity: 1, Density: 0 } });
    });

    it("keeps the user's score and updates the rest when Claude patches the data", () => {
      const onReply = vi.fn();
      const { rerender } = render(<SurfaceRenderer dsl={dsl} data={{ scores: { a: [4, 2] } }} onReply={onReply} />);
      fireEvent.change(score("Two-row header on Clarity"), { target: { value: "1" } });
      rerender(<SurfaceRenderer dsl={dsl} data={{ scores: { a: [5, 3] } }} onReply={onReply} />);
      expect(score("Two-row header on Clarity").value).toBe("1");
      expect(score("Two-row header on Density").value).toBe("3");
      expect(sentScores(onReply)).toEqual({ a: { Clarity: 1 } });
    });

    it("shows the previous revision's options and scores in Previous, and leaves the user's scores alone", () => {
      const previous = parseAndValidateSurface(`surface "v1" title="Header" {
        options { option "a" title="Old header" { text "A" } }
        matrix criteria=["Clarity"] scale=5 scores=$data.scores
      }`).surface;
      render(
        <SurfaceRenderer
          dsl={dsl}
          data={{ scores: { a: [2, 2] } }}
          previousSurface={previous}
          previousData={{ scores: { a: [4] } }}
        />,
      );
      fireEvent.change(score("Two-row header on Clarity"), { target: { value: "1" } });

      fireEvent.click(screen.getByRole("button", { name: "Previous" }));
      expect(screen.getAllByLabelText(/^Score /)).toHaveLength(1);
      expect(score("Old header on Clarity").value).toBe("4");
      expect(score("Old header on Clarity").disabled).toBe(true);

      fireEvent.click(screen.getByRole("button", { name: "Current" }));
      expect(score("Two-row header on Clarity").value).toBe("1");
    });

    it("shows a score that is off the scale, not a number or missing as no score", () => {
      render(<SurfaceRenderer dsl={dsl} data={{ scores: { a: [9, "high"], b: [2.5] } }} />);
      for (const cell of screen.getAllByLabelText(/^Score /)) expect((cell as HTMLSelectElement).value).toBe("0");
    });
  });

  it("supports number keys 1-9 to pick and Accept recommended shortcut", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onReply={onReply} />);

    const region = screen.getByRole("region", { name: "Sidebar Header" });
    fireEvent.keyDown(region, { key: "1" });
    expect((screen.getByRole("radio", { name: /Two-row header/ }) as HTMLInputElement).checked).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Accept↵" }));
    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply.mock.calls[0]![0]).toMatchObject({ surfaceId: "sidebar-header", pick: ["b"] });
  });

  it("picks as many with the number keys as the options take, and takes a pick off again", () => {
    const sent = (options: string, keys: string[], repeat = false) => {
      const onReply = vi.fn();
      const { unmount } = render(
        <SurfaceRenderer
          dsl={`surface "s" title="Steps" wait=true {
            ${options} {
              option "a" title="A"
              option "b" title="B"
            }
          }`}
          onReply={onReply}
        />,
      );
      const surface = screen.getByRole("region", { name: "Steps" });
      for (const key of keys) {
        fireEvent.keyDown(surface, { key });
        if (repeat) fireEvent.keyDown(surface, { key, repeat });
      }
      fireEvent.keyDown(surface, { key: "Enter", metaKey: true });
      unmount();
      return onReply.mock.calls[0]![0].pick;
    };
    expect(sent("options multi=true", ["1", "2"])).toEqual(["a", "b"]);
    expect(sent("options multi=true", ["1", "2", "1"])).toEqual(["b"]);
    expect(sent("options", ["1", "2"])).toEqual(["b"]);
    // A key held down picks once, not on and off.
    expect(sent("options multi=true", ["1", "2"], true)).toEqual(["a", "b"]);
  });

  it("takes the keys from the option you clicked, but not from a text field", () => {
    const onReply = vi.fn();
    const dsl = (options: string) =>
      `surface "nav" title="Nav" wait=true { ${options} { option "a" title="Tabs" { } option "b" title="Rail" recommended=true { } } }`;
    const { rerender } = render(<SurfaceRenderer dsl={dsl("options")} onReply={onReply} />);
    const press = (on: HTMLElement, key: string) => {
      on.focus();
      fireEvent.keyDown(on, { key });
    };
    fireEvent.click(screen.getByRole("radio", { name: /Tabs/ }));
    // It would send Rail, the recommended one, in place of the one you clicked.
    press(screen.getByRole("radio", { name: /Tabs/ }), "Enter");
    expect(onReply).not.toHaveBeenCalled();
    press(screen.getByRole("radio", { name: /Tabs/ }), "2");
    expect(screen.getByRole("radio", { name: /Rail/ })).toHaveProperty("checked", true);
    press(screen.getByLabelText("Note to Claude"), "1");
    expect(screen.getByRole("radio", { name: /Rail/ })).toHaveProperty("checked", true);

    rerender(<SurfaceRenderer key="multi" dsl={dsl("options multi=true")} onReply={onReply} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Tabs/ }));
    press(screen.getByRole("checkbox", { name: /Tabs/ }), "2");
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
  });

  it("accepts the recommended option with Enter, and leaves a comment mode with Esc before anything else", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onReply={onReply} />);
    const surface = screen.getByRole("region", { name: "Sidebar Header" });
    const mode = () => surface.dataset.mode;
    fireEvent.click(screen.getByRole("button", { name: /^Comment/ }));
    expect(mode()).toBe("comment");
    fireEvent.keyDown(surface, { key: "Escape" });
    expect(mode()).toBe("interact");
    expect(onReply).not.toHaveBeenCalled();
    fireEvent.keyDown(surface, { key: "Enter" });
    expect(onReply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ pick: ["b"] }), expect.any(String));
  });

  it("answers a surface that waits with its button's action where nothing takes live actions", () => {
    const onReply = vi.fn();
    render(
      <SurfaceRenderer
        dsl={'surface "go" title="Go" wait=true { button "Deploy" on-click=emit("deploy") }'}
        onReply={onReply}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Deploy" }));
    expect(onReply).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ action: { name: "deploy" } }),
      expect.stringContaining('action "deploy"'),
    );
  });

  it("renders live $data updates and dispatches emit and host actions", () => {
    const onAction = vi.fn();
    const onHostAction = vi.fn();
    const liveDsl = `
      surface "live-board" title="Live Board" slot=stage wait=false {
        progress value=$data.step max=$data.total label="Build"
        list {
          row id="r1" title="Inspect test" on-click=emit("inspect", "r1")
        }
        button label="Open file" on-click=open-file("src/main.ts:10")
      }
    `;

    const { rerender } = render(
      <SurfaceRenderer dsl={liveDsl} data={{ step: 1, total: 4 }} onAction={onAction} onHostAction={onHostAction} />,
    );
    expect(screen.getByRole("progressbar", { name: "Build" }).getAttribute("aria-valuetext")).toBe("1 of 4");

    rerender(
      <SurfaceRenderer dsl={liveDsl} data={{ step: 3, total: 4 }} onAction={onAction} onHostAction={onHostAction} />,
    );
    expect(screen.getByRole("progressbar", { name: "Build" }).getAttribute("aria-valuetext")).toBe("3 of 4");

    fireEvent.click(screen.getByRole("button", { name: "Inspect test" }));
    expect(onAction).toHaveBeenCalledWith("inspect", "r1", {});

    fireEvent.click(screen.getByRole("button", { name: "Open file" }));
    expect(onHostAction).toHaveBeenCalledWith("open-file", ["src/main.ts:10"]);
  });

  it("renders incomplete DSL progressively in streaming mode without crashing", () => {
    const partial = 'surface "stream-demo" title="Streaming" {\n  vstack {\n    text "Arriving now';
    render(<SurfaceRenderer dsl={partial} streaming />);
    expect(screen.getByText("Streaming")).toBeTruthy();
    expect(screen.getByText("Arriving now")).toBeTruthy();
    expect(screen.getByText("streaming")).toBeTruthy();
  });

  it("highlights added and changed nodes when diffing against a previous surface version", () => {
    const v1 = parseAndValidateSurface('surface "s" title="S" { text id="t1" "Old" }').surface!;
    const v2 = parseAndValidateSurface('surface "s" title="S" { text id="t1" "New"\n text id="t2" "Added" }').surface!;

    const { container } = render(<SurfaceRenderer surface={v2} previousSurface={v1} />);
    fireEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(container.querySelector('[data-node-id="t1"]')?.getAttribute("data-diff")).toBe("changed");
    expect(container.querySelector('[data-node-id="t2"]')?.getAttribute("data-diff")).toBe("added");
  });

  it("matches nodes without an id by their place in the tree when the revision has a new surface id", () => {
    const v1 = parseAndValidateSurface(`surface "plan-v1" title="Plan" {
      frame { text "Same copy"\n text "Old copy" }
    }`).surface!;
    const v2 = parseAndValidateSurface(`surface "plan-v2" title="Plan" replaces="plan-v1" {
      frame { text "Same copy"\n text "New copy" }
    }`).surface!;

    const { container } = render(<SurfaceRenderer surface={v2} previousSurface={v1} />);
    fireEvent.click(screen.getByRole("button", { name: "Diff" }));
    const diffOf = (id: string) => container.querySelector(`[data-node-id="${id}"]`)?.getAttribute("data-diff");
    expect(diffOf("plan-v2.frame-0")).toBeNull();
    expect(diffOf("plan-v2.frame-0.text-0")).toBeNull();
    expect(diffOf("plan-v2.frame-0.text-1")).toBe("changed");
    expect(screen.queryByText(/Removed:/)).toBeNull();
  });

  it("says what a revision with a new surface id did to a commented node without an id", () => {
    const v1 = parseAndValidateSurface('surface "plan-v1" title="Plan" { text "Same copy" }').surface!;
    const v2 = parseAndValidateSurface('surface "plan-v2" title="Plan" replaces="plan-v1" { text "Same copy" }')
      .surface!;
    const previousReply = { surfaceId: "plan-v1", comments: [{ target: "plan-v1.text-0", note: "Keep it" }] };
    render(<SurfaceRenderer surface={v2} previousSurface={v1} previousReply={previousReply} onReply={vi.fn()} />);
    const summary = screen.getByRole("region", { name: "Your reply to plan-v1" });
    expect(within(summary).getByRole("listitem").textContent).toBe("@plan-v1.text-0Keep itNot changed");
  });

  describe("a revision whose bound $data changed", () => {
    const v1 = parseAndValidateSurface(`surface "snip" title="Snip" wait=true {
      code id="changed" lang=ts value=$data.changed
      code id="same" lang=ts value=$data.same
      each in=$data.rows { text id="row" $item.name }
      vstack id="alerts" { when "$data.errors > 0" { text "Has errors" } }
    }`).surface!;
    const v2 = parseAndValidateSurface(`surface "snip-v2" title="Snip" replaces="snip" wait=true {
      code id="changed" lang=ts value=$data.changed
      code id="same" lang=ts value=$data.same
      each in=$data.rows { text id="row" $item.name }
      vstack id="alerts" { when "$data.errors > 0" { text "Has errors" } }
    }`).surface!;
    const previousData = { changed: "const a = 1;", same: "const b = 2;", rows: [{ name: "one" }], errors: 3 };
    const data = { changed: "const a = 2;", same: "const b = 2;", rows: [{ name: "uno" }], errors: 0 };

    it("marks a node changed in Diff when the data it shows changed, and not when it didn't", () => {
      const { container } = render(
        <SurfaceRenderer surface={v2} data={data} previousSurface={v1} previousData={previousData} />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Diff" }));
      const diffOf = (id: string) => container.querySelector(`[data-node-id="${id}"]`)?.getAttribute("data-diff");
      expect(diffOf("changed")).toBe("changed");
      expect(diffOf("same")).toBeNull();
      expect(diffOf("row")).toBe("changed");
    });

    it("doesn't count what a feed read since as a change the revision made", () => {
      const tree = (id: string, title: string) =>
        parseAndValidateSurface(`surface "${id}" title="Tree" wait=true feeds=["git.status"] {
          text id="branch" $data.git.status.branch
          text id="title" "${title}"
        }`).surface!;
      const { container } = render(
        <SurfaceRenderer
          surface={tree("tree-v2", "New")}
          data={{ git: { status: { branch: "other" } } }}
          previousSurface={tree("tree", "Old")}
          previousData={{ git: { status: { branch: "main" } } }}
          previousReply={{ surfaceId: "tree", comments: [{ target: "branch", note: "Bigger" }] }}
          onReply={vi.fn()}
        />,
      );
      const reply = screen.getByRole("region", { name: "Your reply to tree" });
      expect(reply.textContent).toContain("Not changed");
      fireEvent.click(screen.getByRole("button", { name: "Diff" }));
      const diffOf = (id: string) => container.querySelector(`[data-node-id="${id}"]`)?.getAttribute("data-diff");
      expect(diffOf("title")).toBe("changed");
      expect(diffOf("branch")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Previous" }));
      expect(screen.getByText("main")).toBeTruthy();
    });

    it("refreshes the open surface alone: not from Previous, and not while it streams in", () => {
      const dsl = (id: string) =>
        `surface "${id}" title="Tree" wait=false feeds=["git.status"] { button "Refresh" on-click=refresh() }`;
      const onHostAction = vi.fn();
      const refresh = () => fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
      const previousSurface = parseAndValidateSurface(dsl("v1")).surface;
      const { rerender } = render(<SurfaceRenderer dsl={dsl("v2")} streaming onHostAction={onHostAction} />);
      refresh();
      expect(onHostAction).not.toHaveBeenCalled();

      rerender(<SurfaceRenderer dsl={dsl("v2")} previousSurface={previousSurface} onHostAction={onHostAction} />);
      refresh();
      expect(onHostAction.mock.calls).toEqual([["refresh", ["v2"]]]);

      fireEvent.click(screen.getByRole("button", { name: "Previous" }));
      refresh();
      expect(onHostAction).toHaveBeenCalledTimes(1);
    });

    it("shows the previous data in Previous", () => {
      render(<SurfaceRenderer surface={v2} data={data} previousSurface={v1} previousData={previousData} />);
      fireEvent.click(screen.getByRole("button", { name: "Previous" }));
      expect(screen.getByText("one")).toBeTruthy();
      expect(screen.queryByText("uno")).toBeNull();
    });

    it("says Changed for a comment on a node whose data changed", () => {
      const previousReply = {
        surfaceId: "snip",
        comments: [
          { target: "changed:1", note: "Bump it" },
          { target: "same", note: "Fine" },
          { target: "alerts", note: "Fix the errors" },
        ],
      };
      render(
        <SurfaceRenderer
          surface={v2}
          data={data}
          previousSurface={v1}
          previousData={previousData}
          previousReply={previousReply}
          onReply={vi.fn()}
        />,
      );
      const summary = screen.getByRole("region", { name: "Your reply to snip" });
      expect(
        within(summary)
          .getAllByRole("listitem")
          .map((li) => li.textContent),
      ).toEqual(["@changed:1Bump itChanged", "@sameFineNot changed", "@alertsFix the errorsChanged"]);
    });
  });

  it("says Changed or Not changed for a comment on an item inside each by that item's data", () => {
    const v1 = parseAndValidateSurface(`surface "rows" title="Rows" wait=true {
      each in=$data.rows { text id="row" $item.name }
    }`).surface!;
    const v2 = parseAndValidateSurface(`surface "rows-v2" title="Rows" replaces="rows" wait=true {
      each in=$data.rows { text id="row" $item.name }
    }`).surface!;
    const previousData = { rows: [{ name: "one" }, { name: "two" }, { name: "three" }] };
    const data = { rows: [{ name: "one" }, { name: "deux" }] };
    const previousReply = {
      surfaceId: "rows",
      comments: [
        { target: "row[0]", note: "Fine" },
        { target: "row[1]", note: "Translate it" },
        { target: "row[2]", note: "Drop it" },
      ],
    };
    render(
      <SurfaceRenderer
        surface={v2}
        data={data}
        previousSurface={v1}
        previousData={previousData}
        previousReply={previousReply}
        onReply={vi.fn()}
      />,
    );
    const summary = screen.getByRole("region", { name: "Your reply to rows" });
    expect(
      within(summary)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["@row[0]FineNot changed", "@row[1]Translate itChanged", "@row[2]Drop itRemoved"]);
  });

  describe("a revision with the user's reply to the surface it replaces", () => {
    const v1 = parseAndValidateSurface(`surface "card" title="Card" wait=true {
      tokens {
        --gap "8px"
        --radius "4px"
      }
      text id="t1" "Old title"
      text id="t2" "Body"
      text id="t3" "Footer"
      vstack id="list" {
        text "One"
      }
    }`).surface!;
    const v2 = parseAndValidateSurface(`surface "card-v2" title="Card" replaces="card" wait=true {
      tokens {
        --gap "8px"
        --radius "6px"
      }
      text id="t1" "Title"
      text id="t2" "Body"
      vstack id="list" {
        text "One"
        text "Two"
      }
    }`).surface!;
    const previousReply = {
      surfaceId: "card",
      comments: [
        { target: "t2", note: "Warmer" },
        { target: "t3", note: "Drop it" },
        { target: "list", note: "Add a second item" },
        { target: "card", note: "Calmer overall" },
        { target: "nowhere", note: "Lost" },
      ],
      edits: [{ target: "t1", before: "Old title", after: "Title" }],
      tokens: { "--gap": "12px", "--radius": "6px", "--shadow": "none" },
      note: "Keep it short",
    };

    it("lists its comments, edits and note with what the revision did to each element and all inside it", () => {
      render(<SurfaceRenderer surface={v2} previousSurface={v1} previousReply={previousReply} onReply={vi.fn()} />);
      const summary = screen.getByRole("region", { name: "Your reply to card" });
      expect(
        within(summary)
          .getAllByRole("listitem")
          .map((li) => li.textContent),
      ).toEqual([
        "@t2WarmerNot changed",
        "@t3Drop itRemoved",
        "@listAdd a second itemChanged",
        "@cardCalmer overallChanged",
        "@nowhereLost",
        "@t1“Old title” to “Title”Changed",
        "Note: Keep it short",
        "1 token change carried over (--gap)Reset tokens",
      ]);
    });

    it("starts with its token changes that still apply, and Reset tokens drops them", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer surface={v2} previousSurface={v1} previousReply={previousReply} onReply={onReply} />);
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      expect(onReply.mock.lastCall?.[0]).toMatchObject({ surfaceId: "card-v2", tokens: { "--gap": "12px" } });

      fireEvent.click(screen.getByRole("button", { name: "Reset tokens" }));
      expect(screen.queryByText(/carried over/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      expect(onReply.mock.lastCall?.[0]).not.toHaveProperty("tokens");
    });

    it("changes nothing without one, or in read-only replay", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer surface={v2} previousSurface={v1} onReply={onReply} />);
      expect(screen.queryByRole("region", { name: /Your reply/ })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      expect(onReply.mock.lastCall?.[0]).toEqual({ surfaceId: "card-v2" });

      cleanup();
      render(<SurfaceRenderer surface={v2} previousSurface={v1} previousReply={previousReply} readOnly />);
      expect(screen.queryByRole("region", { name: /Your reply/ })).toBeNull();
    });
  });

  it("hides reply actions and edit/comment controls in readOnly replay mode", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={MOCKUP_DSL} onReply={onReply} readOnly />);

    expect(screen.getByText("Sidebar Header")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Send/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Accept/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Comment/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /Edit copy/i })).toBeNull();
  });

  it("renders data-driven each loops with $item/$index bindings and dynamic actions", () => {
    const onHostAction = vi.fn();
    const dsl = `
      surface "checks" title="Checks" slot=stage wait=false {
        each in=$data.checks empty="No checks" {
          row title=$item.name badge=$item.state tone=$item.tone on-click=open-file($item.file)
        }
      }
    `;
    const { rerender } = render(
      <SurfaceRenderer
        dsl={dsl}
        data={{
          checks: [
            { name: "lint", state: "pass", tone: "ok", file: "src/a.ts" },
            { name: "unit", state: "fail", tone: "danger", file: "src/b.ts" },
          ],
        }}
        onHostAction={onHostAction}
      />,
    );

    expect(screen.getByText("lint")).toBeTruthy();
    expect(screen.getByText("unit")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /unit/i }));
    expect(onHostAction).toHaveBeenCalledWith("open-file", ["src/b.ts"]);

    rerender(<SurfaceRenderer dsl={dsl} data={{ checks: [] }} onHostAction={onHostAction} />);
    expect(screen.getByText("No checks")).toBeTruthy();
  });

  it("sets what a button in a list names on its own row, in $ui and in the reply", () => {
    const onReply = vi.fn();
    render(
      <SurfaceRenderer
        dsl={`surface "s" title="Steps" wait=true {
          state { from="none" }
          each in=$data.steps {
            button label=$item.name on-click=set($ui.step, $item.id)
            button label="Start" on-click=set($ui.from, $ui.step)
            button label="Owner" on-click=set($ui.owner, $data.owners.0)
          }
          when "$ui.step == 'ship'" { text "Shipping it" }
        }`}
        data={{
          steps: [
            { id: "build", name: "Build" },
            { id: "ship", name: "Ship" },
          ],
          owners: ["core"],
        }}
        onReply={onReply}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ship" }));
    expect(screen.getByText("Shipping it")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Start" })[1]!);
    fireEvent.click(screen.getAllByRole("button", { name: "Owner" })[1]!);
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(onReply.mock.calls[0]![0].ui).toEqual({ step: "ship", from: "ship", owner: "core" });
  });

  it("renders sortable and filterable table bound to $data and $ui", () => {
    const dsl = `
      surface "bench" title="Benchmarks" slot=stage wait=false {
        state { q="" }
        input bind=$ui.q label="Filter"
        table from=$data.rows cols=["name", "ms"] filter=$ui.q
      }
    `;
    render(
      <SurfaceRenderer
        dsl={dsl}
        data={{
          rows: [
            { name: "beta", ms: 20 },
            { name: "alpha", ms: 5 },
          ],
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /ms/i }));
    const cellsAsc = screen.getAllByRole("cell").map((td) => td.textContent);
    expect(cellsAsc).toEqual(["alpha", "5", "beta", "20"]);

    fireEvent.click(screen.getByRole("button", { name: /ms/i }));
    const cellsDesc = screen.getAllByRole("cell").map((td) => td.textContent);
    expect(cellsDesc).toEqual(["beta", "20", "alpha", "5"]);

    fireEvent.change(screen.getByLabelText("Filter"), { target: { value: "alp" } });
    expect(screen.getAllByRole("cell").map((td) => td.textContent)).toEqual(["alpha", "5"]);
  });

  it("draws a table's cells by what their column holds, and marks the two that say where files move", () => {
    const rows = [
      { Now: "src/a.ts", After: "src/main/a.ts", Files: 2, Checks: "passed", Why: "See docs/plan.md" },
      { Now: "b.ts", After: "src/b.ts", Files: 14, Checks: "failed", Why: "Beside a.ts" },
    ];
    const cells = () =>
      screen
        .getAllByRole("cell")
        .slice(0, 5)
        .map((td) => [td.textContent, td.dataset.kind, td.dataset.move]);
    const show = (data: typeof rows) => (
      <SurfaceRenderer dsl={'surface "t" title="T" { table from=$data.rows }'} data={{ rows: data }} />
    );
    const { rerender } = render(show(rows));
    expect(cells()).toEqual([
      ["src/a.ts", "path", "from"],
      ["src/main/a.ts", "path", "to"],
      ["2", "number", undefined],
      ["passed", "status", undefined],
      ["See docs/plan.md", "text", undefined],
    ]);
    expect(screen.getByText("passed").getAttribute("data-tone")).toBe("ok");
    expect(screen.getByText("docs/plan.md").className).toBe("kd-surf-path");
    rerender(show(rows.map((row) => ({ ...row, After: "src/other.ts" }))));
    expect(cells().map(([, , move]) => move)).toEqual(Array(5).fill(undefined));
  });

  it("stacks a table's rows when narrow only if its columns don't fit there", () => {
    const small = (name: string) => {
      const { container } = render(
        <SurfaceRenderer dsl={'surface "t" title="T" { table from=$data.rows }'} data={{ rows: [{ name, ms: 5 }] }} />,
      );
      return container.querySelector<HTMLElement>(".kd-surf-table-wrap")?.dataset.small;
    };
    expect(small("tests/surface-stage")).toBe("true");
    expect(small("The entry point, at the top of the main folder")).toBeUndefined();
  });

  describe("links to web pages", () => {
    const pulls = [
      { Title: "Add search", Author: "Kim", url: "https://example.com/pull/1" },
      { Title: "Local only", Author: "Ola", url: "file:///etc/passwd" },
    ];
    const dsl = `
      surface "pulls" title="Pulls" slot=stage wait=false {
        list { each in=$data.pulls { row title=$item.Title href=$item.url } }
        each in=$data.pulls { button label=$item.Author href=$item.url }
        table from=$data.pulls link="url"
      }
    `;
    const addresses = () => screen.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")]);

    it("opens from a row, a button and a table's first cell, in the browser", () => {
      render(<SurfaceRenderer dsl={dsl} data={{ pulls }} />);
      const page = "https://example.com/pull/1";
      expect(addresses()).toEqual([
        ["Add search", page],
        ["Kim", page],
        ["Add search", page],
      ]);
      for (const link of screen.getAllByRole("link")) {
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.title).toBe(page);
      }
      // The address isn't a column of its own.
      expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Title", "Author"]);
    });

    it("leaves an address that isn't https as text, and its button disabled", () => {
      render(<SurfaceRenderer dsl={dsl} data={{ pulls: pulls.slice(1) }} />);
      expect(screen.queryAllByRole("link")).toEqual([]);
      expect(screen.getByRole("button", { name: "Ola" })).toHaveProperty("disabled", true);
    });

    it("opens from the first cell that has text, also when the address is all a row holds", () => {
      const rows = [{ Tag: "", Title: "Move the cart", url: "https://example.com/2" }];
      const { rerender } = render(
        <SurfaceRenderer
          dsl={'surface "p" title="P" { table from=$data.rows cols=["Tag", "Title"] link="url" }'}
          data={{ rows }}
        />,
      );
      expect(addresses()).toEqual([["Move the cart", "https://example.com/2"]]);
      rerender(
        <SurfaceRenderer
          dsl={'surface "p" title="P" { table from=$data.rows link="url" }'}
          data={{ rows: [{ url: "https://example.com/3" }] }}
        />,
      );
      expect(addresses()).toEqual([["https://example.com/3", "https://example.com/3"]]);
    });

    it("keeps a control in a linked row out of the link", () => {
      const row = 'row title="Add search" href="https://example.com/1" { button label="Approve" on-click=emit("ok") }';
      render(<SurfaceRenderer dsl={`surface "p" title="P" { ${row} }`} onAction={vi.fn()} />);
      const approve = screen.getByRole("button", { name: "Approve" });
      expect(screen.getByRole("link").contains(approve)).toBe(false);
    });

    it("isn't a link while its address is still being written", () => {
      const half = 'surface "p" title="P" {\n row title="Add search" href="https://example.com/pu';
      render(<SurfaceRenderer dsl={half} streaming={true} />);
      expect(screen.getByText("Add search")).toBeTruthy();
      expect(screen.queryByRole("link")).toBeNull();
    });

    it("keeps Enter for itself on a surface with a recommendation", () => {
      const onReply = vi.fn();
      const ask = `surface "ask" title="Ask" wait=true {
        recommend "a" confidence=medium why="Smaller"
        options { option "a" title="A" { text "One" } option "b" title="B" { text "Two" } }
        row title="Read the docs" href="https://example.com/docs"
      }`;
      render(<SurfaceRenderer dsl={ask} onReply={onReply} />);
      const link = screen.getByRole("link");
      // False would mean the surface took the key, and the browser then wouldn't follow the link.
      expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
      expect(onReply).not.toHaveBeenCalled();
    });
  });

  describe("pins on a frame", () => {
    const PINNED = `surface "head" title="Head" wait=true {
      frame id="top" source="src/Head.tsx" { button "Save" on-click=emit("save") }
      frame id="low" { text "Low" }
    }`;
    // jsdom lays nothing out, so the frame gets a size here.
    const dropPin = (frame: string, at: { x: number; y: number }, note: string) => {
      const layer = screen.getByRole("button", { name: `Drop a pin on ${frame}` });
      layer.getBoundingClientRect = () => new DOMRect(100, 50, 200, 100);
      fireEvent.click(layer.parentElement as HTMLElement, { detail: 1, clientX: at.x, clientY: at.y });
      if (note) fireEvent.change(document.activeElement as HTMLElement, { target: { value: note } });
    };
    const comment = () => fireEvent.click(screen.getByRole("button", { name: /^Comment/ }));
    const sent = (onReply: ReturnType<typeof vi.fn>) => {
      fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
      return onReply.mock.lastCall?.[0];
    };

    it("drops numbered pins where the user clicks and sends each with its place and the frame's file", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer dsl={PINNED} onReply={onReply} />);
      expect(screen.queryByRole("button", { name: /^Drop a pin/ })).toBeNull();
      comment();
      dropPin("top", { x: 150, y: 60 }, "Tighter");
      dropPin("low", { x: 300, y: 150 }, "Bolder");
      expect(screen.getByRole("button", { name: /^Pin 2: Bolder/ })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Comment (2)" })).toBeTruthy();
      expect(sent(onReply)).toEqual({
        surfaceId: "head",
        pins: [
          { target: "top", x: 25, y: 10, note: "Tighter" },
          { target: "low", x: 100, y: 100, note: "Bolder" },
        ],
        sources: { top: "src/Head.tsx" },
      });
    });

    it("pins the inner of two frames, and a mockup's button instead of pressing it", () => {
      const onReply = vi.fn();
      const nested = `surface "s" title="S" wait=true {
        frame id="page" { frame id="dialog" { button "Save" on-click=emit("save") } }
      }`;
      render(<SurfaceRenderer dsl={nested} onReply={onReply} />);
      comment();
      fireEvent.click(screen.getByRole("button", { name: "Save" }), { detail: 1 });
      expect(onReply).not.toHaveBeenCalled();
      fireEvent.change(screen.getByLabelText("Note for Pin 1"), { target: { value: "Say Post" } });
      expect(sent(onReply).pins).toMatchObject([{ target: "dialog", note: "Say Post" }]);
    });

    it("detaches a pin whose frame a patch took away, without a change to $data", () => {
      const onReply = vi.fn();
      const { rerender } = render(<SurfaceRenderer dsl={PINNED} onReply={onReply} />);
      comment();
      dropPin("low", { x: 150, y: 60 }, "Bolder");
      rerender(<SurfaceRenderer dsl={PINNED.replace('"low"', '"foot"')} onReply={onReply} />);
      expect(screen.getByRole("region", { name: "Detached comments and edits" }).textContent).toContain("@lowBolder");
      expect(sent(onReply)).toEqual({ surfaceId: "head" });
    });

    it("follows and detaches pins when a patch changes the loop's own list", () => {
      const onReply = vi.fn();
      const listed = (items: string) =>
        `surface "s" title="S" wait=true { each in=${items} { frame id="f" { text $item } } }`;
      const { rerender } = render(<SurfaceRenderer dsl={listed('["a", "b", "c"]')} onReply={onReply} />);
      comment();
      dropPin("f[0]", { x: 150, y: 60 }, "On a");
      dropPin("f[2]", { x: 150, y: 60 }, "On c");
      rerender(<SurfaceRenderer dsl={listed('["b", "a"]')} onReply={onReply} />);
      expect(screen.getByRole("region", { name: "Detached comments and edits" }).textContent).toContain("@f[2]On c");
      expect(sent(onReply).pins).toMatchObject([{ target: "f[1]", note: "On a" }]);
    });

    it("edits and deletes a pin, and the ones after it take the next number down", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer dsl={PINNED} onReply={onReply} />);
      comment();
      dropPin("top", { x: 150, y: 60 }, "First");
      dropPin("top", { x: 200, y: 60 }, "Second");
      fireEvent.click(screen.getByRole("button", { name: /^Pin 1: First/ }));
      fireEvent.click(screen.getByRole("button", { name: "Delete pin" }));
      fireEvent.click(screen.getByRole("button", { name: /^Pin 1: Second/ }));
      fireEvent.change(screen.getByLabelText("Note for Pin 1"), { target: { value: "Only" } });
      expect(sent(onReply).pins).toEqual([{ target: "top", x: 50, y: 10, note: "Only" }]);
    });

    it("drops a pin left without a note", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer dsl={PINNED} onReply={onReply} />);
      comment();
      dropPin("top", { x: 150, y: 60 }, "");
      dropPin("low", { x: 150, y: 60 }, "Kept");
      expect(screen.getByRole("button", { name: /^Pin 1: Kept/ })).toBeTruthy();
      fireEvent.change(screen.getByLabelText("Note for Pin 1"), { target: { value: " " } });
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("button", { name: /^Pin/ })).toBeNull();
      expect(sent(onReply)).toEqual({ surfaceId: "head" });
    });

    it("drops one in the middle from the keyboard, gives it the focus after its note, and moves it with the arrows", () => {
      const onReply = vi.fn();
      render(<SurfaceRenderer dsl={PINNED} onReply={onReply} />);
      comment();
      fireEvent.click(screen.getByRole("button", { name: "Drop a pin on top" }));
      const note = screen.getByLabelText("Note for Pin 1");
      expect(document.activeElement).toBe(note);
      fireEvent.change(note, { target: { value: "Here" } });
      fireEvent.keyDown(note, { key: "Enter" });
      const pin = screen.getByRole("button", { name: /^Pin 1: Here/ });
      expect(document.activeElement).toBe(pin);
      fireEvent.keyDown(pin, { key: "ArrowLeft" });
      fireEvent.keyDown(pin, { key: "ArrowDown" });
      fireEvent.keyDown(pin, { key: "ArrowDown" });
      expect(sent(onReply).pins).toEqual([{ target: "top", x: 49, y: 52, note: "Here" }]);
    });

    it("follows a frame inside each to its new index, and detaches the note when its item is gone", () => {
      const { surface } = parseAndValidateSurface(
        'surface "s" title="S" wait=true { each in=$data.rows { frame id="f" { text $item.name } } }',
      );
      if (!surface) throw new Error("No surface");
      const [one, two] = [
        { id: 1, name: "one" },
        { id: 2, name: "two" },
      ];
      const onReply = vi.fn();
      const view = (rows: { id: number; name: string }[]) => (
        <SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />
      );
      const { rerender } = render(view([one, two]));
      comment();
      dropPin("f[1]", { x: 150, y: 60 }, "First");
      dropPin("f[1]", { x: 200, y: 60 }, "Second");
      rerender(view([two, one]));
      expect(sent(onReply).pins).toEqual([
        { target: "f[0]", x: 25, y: 10, note: "First" },
        { target: "f[0]", x: 50, y: 10, note: "Second" },
      ]);
      rerender(view([one]));
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      expect(
        within(detached)
          .getAllByRole("listitem")
          .map((li) => li.textContent),
      ).toEqual(["@f[0]FirstDiscard", "@f[0]SecondDiscard"]);
      expect(sent(onReply).pins).toBeUndefined();
    });

    it("lists the pins of the previous reply with what the revision did to their frame", () => {
      const v1 = parseAndValidateSurface(PINNED).surface;
      const v2 = parseAndValidateSurface(PINNED.replace("Low", "Lower")).surface;
      if (!v1 || !v2) throw new Error("No surface");
      const pins = [
        { target: "top", x: 1, y: 1, note: "Tighter" },
        { target: "low", x: 1, y: 1, note: "Bolder" },
      ];
      render(<SurfaceRenderer surface={v2} previousSurface={v1} previousReply={{ surfaceId: "head", pins }} />);
      const items = within(screen.getByRole("region", { name: "Your reply to head" })).getAllByRole("listitem");
      expect(items.map((li) => li.textContent)).toEqual(["Pin 1 @topTighterNot changed", "Pin 2 @lowBolderChanged"]);
    });
  });

  it("numbers a diff's lines by the new file, and none that aren't in it", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`
      surface "change" title="Change" slot=stage wait=true {
        diff id="d" file="src/a.ts" value=$data.patch
        diff value=$data.bare
      }`}
        data={{
          patch:
            "--- a/a.ts\n+++ b/a.ts\n@@ -3,2 +3,2 @@\n-old\n+new\n same\n@@ -40 +40,2 @@\n far\n+more\ndiff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-x\n+y\n",
          bare: "-old\n+new",
        }}
      />,
    );
    const [patch, bare] = container.querySelectorAll(".kd-surf-code");
    const numbers = [...(patch?.querySelectorAll(".kd-surf-line-num") ?? [])].map((n) => n.textContent);
    expect(numbers).toEqual(["", "", "", "", "3", "4", "", "40", "41", "", "", "", "", "", "1"]);
    expect(patch?.querySelector(".kd-surf-code-head")?.textContent).toContain("src/a.ts+3 −2");
    expect(bare?.querySelector(".kd-surf-line-num")).toBeNull();

    // A comment names the line's place in the diff, since a removed line has no other.
    fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
    fireEvent.click(within(patch as HTMLElement).getByRole("button", { name: "Comment on diff line 4" }));
    expect(screen.getByLabelText("Comment note for d:4")).toBeTruthy();
    fireEvent.click(within(patch as HTMLElement).getByRole("button", { name: "Comment on line 41" }));
    expect(screen.getByLabelText("Comment note for d:9")).toBeTruthy();
  });

  it("offers Wrap only when lines run past the edge, and copies the code", async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const wide = vi.spyOn(Element.prototype, "scrollWidth", "get").mockReturnValue(900);
    const dsl = `
      surface "s" title="S" slot=stage {
        code file="src/a.ts" """
const a = 1;
const b = 2;
"""
      }`;
    const { container, unmount } = render(<SurfaceRenderer dsl={dsl} />);
    const wrap = screen.getByRole("button", { name: "Wrap" });
    expect(wrap.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(wrap);
    expect(wrap.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".kd-surf-pre")?.hasAttribute("data-wrap")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(await screen.findByText("Copied.")).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith("const a = 1;\nconst b = 2;");
    unmount();

    wide.mockReturnValue(0);
    render(<SurfaceRenderer dsl={dsl} />);
    expect(screen.queryByRole("button", { name: "Wrap" })).toBeNull();
    wide.mockRestore();
    vi.unstubAllGlobals();
  });

  it("shows one line without numbers, gives a plain block Copy, and a mockup's code no tools", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`
      surface "s" title="S" slot=stage {
        code lang=sh "npm run check"
        code """
one
two
"""
        frame {
          code file="src/a.ts" "const a = 1;"
          code """
one
two
"""
        }
      }`}
      />,
    );
    const [command, plain, drawn, bare] = container.querySelectorAll<HTMLElement>(".kd-surf-code");
    expect(command?.querySelector(".kd-surf-code-head, .kd-surf-line-num")).toBeNull();
    expect(command?.querySelector("[data-shell]")).not.toBeNull();
    expect(within(command as HTMLElement).getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(drawn?.textContent).toContain("src/a.ts");
    expect(within(drawn as HTMLElement).queryByRole("button", { name: /Copy|Wrap/ })).toBeNull();
    expect(within(plain as HTMLElement).getByRole("button", { name: "Copy" })).toBeTruthy();
    expect(bare?.querySelector(".kd-surf-code-head")).toBeNull();
  });

  it("supports line-range comments on code blocks and serializes them into reply DSL", () => {
    const onReply = vi.fn();
    const dsl = `
      surface "review-snip" title="Review" slot=stage wait=true {
        code id="snip" lang=ts """
const a = 1;
const b = 2;
const c = a + b;
"""
      }
    `;
    render(<SurfaceRenderer dsl={dsl} onReply={onReply} />);

    fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
    fireEvent.click(screen.getByRole("button", { name: "Comment on line 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Comment on line 3" }), { shiftKey: true });
    fireEvent.change(screen.getByLabelText("Comment note for snip:1-3"), {
      target: { value: "Simplify sum" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Send/i }));

    expect(onReply).toHaveBeenCalledTimes(1);
    expect(onReply.mock.calls[0]?.[1]).toContain('comment @snip:1-3 "Simplify sum"');
  });

  it("renders a code body bound to $data and keeps its line-range comments", () => {
    const onReply = vi.fn();
    const dsl = `
      surface "bound-snip" title="Review" slot=stage wait=true {
        code id="snip" lang=ts value=$data.source
        diff id="change" file="src/a.ts" value=$data.patch
      }
    `;
    const { container } = render(
      <SurfaceRenderer
        dsl={dsl}
        data={{ source: "const a = 1;\nconst b = 2;", patch: "-const a = 1;\n+const a = 2;" }}
        onReply={onReply}
      />,
    );

    const [code, diff] = container.querySelectorAll(".kd-surf-pre");
    expect(code?.textContent).toContain("const a = 1;");
    expect(code?.textContent).toContain("const b = 2;");
    expect(diff?.textContent).toContain("const a = 2;");

    fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
    fireEvent.click(screen.getAllByRole("button", { name: "Comment on line 2" })[0] as HTMLElement);
    fireEvent.change(screen.getByLabelText("Comment note for snip:2"), { target: { value: "Name it total" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send/i }));

    expect(onReply.mock.calls[0]?.[1]).toContain('comment @snip:2 "Name it total"');
  });

  it("gives each item inside each its own comment target, for the node and its lines", () => {
    const onReply = vi.fn();
    const dsl = `
      surface "files" title="Files" slot=stage wait=true {
        each in=$data.files {
          code id="snippet" file=$item.path value=$item.body
        }
      }
    `;
    const files = [
      { path: "src/a.ts", body: "const a = 1;\nconst b = 2;" },
      { path: "src/b.ts", body: "const c = 3;\nconst d = 4;" },
    ];
    render(<SurfaceRenderer dsl={dsl} data={{ files }} onReply={onReply} />);

    fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
    const [, secondPin] = screen.getAllByRole("button", { name: /^Comment on snippet/ });
    fireEvent.click(secondPin as HTMLElement);
    fireEvent.change(screen.getByLabelText("Comment note for snippet[1]"), { target: { value: "Wrong file" } });
    const [firstLine2] = screen.getAllByRole("button", { name: "Comment on line 2" });
    fireEvent.click(firstLine2 as HTMLElement);
    fireEvent.change(screen.getByLabelText("Comment note for snippet[0]:2"), { target: { value: "Name it total" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send/i }));

    expect(onReply.mock.calls[0]?.[0].comments).toEqual([
      { target: "snippet[1]", note: "Wrong file" },
      { target: "snippet[0]:2", note: "Name it total" },
    ]);
    expect(onReply.mock.calls[0]?.[1]).toContain('comment @snippet[1] "Wrong file"');
  });

  describe("a draft comment on an item inside each when a patch changes the data", () => {
    const surface = parseAndValidateSurface(`surface "rows" title="Rows" wait=true {
      each in=$data.rows { text id="row" $item.name }
    }`).surface!;
    const draftOnSecondRow = (rows: { id: number; name: string }[]) => {
      const onReply = vi.fn();
      const view = render(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
      fireEvent.click(screen.getByRole("button", { name: "Comment on row[1]" }));
      fireEvent.change(screen.getByLabelText("Comment note for row[1]"), { target: { value: "Rename it" } });
      return { onReply, rerender: view.rerender };
    };

    it("follows its item to the item's new index", () => {
      const { onReply, rerender } = draftOnSecondRow([
        { id: 1, name: "one" },
        { id: 2, name: "two" },
      ]);
      const rows = [
        { id: 0, name: "zero" },
        { id: 1, name: "one" },
        { id: 2, name: "two" },
      ];
      rerender(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "row[2]", note: "Rename it" }]);
    });

    it("follows an item whose fields changed by its id field", () => {
      const { onReply, rerender } = draftOnSecondRow([
        { id: 1, name: "one" },
        { id: 2, name: "two" },
      ]);
      const rows = [
        { id: 2, name: "two, renamed" },
        { id: 1, name: "one" },
      ];
      rerender(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "row[0]", note: "Rename it" }]);
    });

    it("shows the comment as detached, and leaves it out of the reply, when its item is gone", () => {
      const { onReply, rerender } = draftOnSecondRow([
        { id: 1, name: "one" },
        { id: 2, name: "two" },
      ]);
      const rows = [
        { id: 1, name: "one" },
        { id: 3, name: "three" },
      ];
      rerender(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      expect(within(detached).getByRole("listitem").textContent).toContain("@row[1]Rename it");
      expect(screen.queryByLabelText("Comment note for row[1]")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].comments).toBeUndefined();

      fireEvent.click(within(detached).getByRole("button", { name: "Discard" }));
      expect(screen.queryByRole("region", { name: "Detached comments and edits" })).toBeNull();
    });

    it("keeps both comments, and discards each alone, when two patches detach one target", () => {
      const { onReply, rerender } = draftOnSecondRow([
        { id: 1, name: "one" },
        { id: 2, name: "two" },
      ]);
      rerender(
        <SurfaceRenderer
          surface={surface}
          data={{
            rows: [
              { id: 1, name: "one" },
              { id: 3, name: "three" },
            ],
          }}
          onReply={onReply}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Comment on row[1]" }));
      fireEvent.change(screen.getByLabelText("Comment note for row[1]"), { target: { value: "Shorter" } });
      rerender(
        <SurfaceRenderer
          surface={surface}
          data={{
            rows: [
              { id: 1, name: "one" },
              { id: 4, name: "four" },
            ],
          }}
          onReply={onReply}
        />,
      );
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      const shown = () =>
        within(detached)
          .getAllByRole("listitem")
          .map((li) => li.textContent);
      expect(shown()).toEqual([expect.stringContaining("@row[1]Rename it"), expect.stringContaining("@row[1]Shorter")]);

      fireEvent.click(within(detached).getAllByRole("button", { name: "Discard" })[0] as HTMLElement);
      expect(shown()).toEqual([expect.stringContaining("@row[1]Shorter")]);
    });

    const commentOn = (target: string, note: string) => {
      fireEvent.click(screen.getByRole("button", { name: `Comment on ${target}` }));
      fireEvent.change(screen.getByLabelText(`Comment note for ${target}`), { target: { value: note } });
    };

    it("keeps the item that stayed at its index, and detaches the other, when two land on one item", () => {
      const onReply = vi.fn();
      const same = { id: 1, name: "one" };
      const view = render(<SurfaceRenderer surface={surface} data={{ rows: [same, same] }} onReply={onReply} />);
      fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
      commentOn("row[0]", "First");
      commentOn("row[1]", "Second");

      view.rerender(<SurfaceRenderer surface={surface} data={{ rows: [same] }} onReply={onReply} />);
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      expect(within(detached).getByRole("listitem").textContent).toContain("@row[1]Second");
      expect(screen.queryByLabelText("Comment note for row[0]")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "row[0]", note: "First" }]);
    });

    it("keeps the equal item over one matched by its id field when two land on one item", () => {
      const onReply = vi.fn();
      const rows = [
        { id: 0, name: "zero" },
        { id: 1, name: "one" },
        { id: 1, name: "one, again" },
      ];
      const view = render(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
      commentOn("row[2]", "By id");
      commentOn("row[1]", "Equal");

      view.rerender(<SurfaceRenderer surface={surface} data={{ rows: [{ id: 1, name: "one" }] }} onReply={onReply} />);
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      expect(within(detached).getByRole("listitem").textContent).toContain("@row[2]By id");
      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].comments).toEqual([{ target: "row[0]", note: "Equal" }]);
    });

    it("detaches both when two land on one item by the same rule", () => {
      const onReply = vi.fn();
      const same = { id: 1, name: "one" };
      const rows = [{ id: 0, name: "zero" }, same, same];
      const view = render(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
      commentOn("row[1]", "First");
      commentOn("row[2]", "Second");

      view.rerender(<SurfaceRenderer surface={surface} data={{ rows: [same] }} onReply={onReply} />);
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      expect(
        within(detached)
          .getAllByRole("listitem")
          .map((li) => li.textContent),
      ).toEqual([expect.stringContaining("@row[1]First"), expect.stringContaining("@row[2]Second")]);
      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].comments).toBeUndefined();
    });
  });

  it("keys a copy edit inside each by its item, so it changes that item alone", () => {
    const onReply = vi.fn();
    const dsl = `
      surface "labels" title="Labels" wait=true {
        each in=$data.labels { text id="label" $item editable=true }
      }
    `;
    render(<SurfaceRenderer dsl={dsl} data={{ labels: ["Alpha", "Beta"] }} onReply={onReply} />);
    fireEvent.doubleClick(screen.getByText("Beta"));
    fireEvent.change(screen.getByLabelText("Edit label[1]"), { target: { value: "Gamma" } });
    fireEvent.keyDown(screen.getByLabelText("Edit label[1]"), { key: "Enter" });

    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Gamma")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
    expect(onReply.mock.calls[0]?.[0].edits).toEqual([{ target: "label[1]", before: "Beta", after: "Gamma" }]);
    expect(onReply.mock.calls[0]?.[1]).toContain('edit @label[1] "Beta" -> "Gamma"');
  });

  describe("a draft copy edit on an item inside each when a patch changes the data", () => {
    const surface = parseAndValidateSurface(`surface "labels" title="Labels" wait=true {
      each in=$data.rows { text id="label" $item.name editable=true }
    }`).surface!;
    const editSecondRow = (rows: { id: number; name: string }[]) => {
      const onReply = vi.fn();
      const view = render(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      fireEvent.doubleClick(screen.getByText("Beta"));
      fireEvent.change(screen.getByLabelText("Edit label[1]"), { target: { value: "Gamma" } });
      fireEvent.keyDown(screen.getByLabelText("Edit label[1]"), { key: "Enter" });
      return { onReply, rerender: view.rerender };
    };

    it("follows its item to the item's new index", () => {
      const { onReply, rerender } = editSecondRow([
        { id: 1, name: "Alpha" },
        { id: 2, name: "Beta" },
      ]);
      const rows = [
        { id: 0, name: "Zero" },
        { id: 1, name: "Alpha" },
        { id: 2, name: "Beta" },
      ];
      rerender(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      expect(screen.getByText("Alpha")).toBeTruthy();
      expect(screen.getByText("Gamma")).toBeTruthy();
      expect(screen.queryByText("Beta")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].edits).toEqual([{ target: "label[2]", before: "Beta", after: "Gamma" }]);
    });

    it("shows the edit as detached, and leaves it out of the reply, when its item is gone", () => {
      const { onReply, rerender } = editSecondRow([
        { id: 1, name: "Alpha" },
        { id: 2, name: "Beta" },
      ]);
      const rows = [
        { id: 1, name: "Alpha" },
        { id: 3, name: "Delta" },
      ];
      rerender(<SurfaceRenderer surface={surface} data={{ rows }} onReply={onReply} />);
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      expect(within(detached).getByRole("listitem").textContent).toContain("@label[1]“Beta” to “Gamma”");
      expect(screen.getByText("Delta")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].edits).toBeUndefined();

      fireEvent.click(within(detached).getByRole("button", { name: "Discard" }));
      expect(screen.queryByRole("region", { name: "Detached comments and edits" })).toBeNull();
    });

    it("keeps both edits, and discards each alone, when two patches detach one target", () => {
      const { onReply, rerender } = editSecondRow([
        { id: 1, name: "Alpha" },
        { id: 2, name: "Beta" },
      ]);
      rerender(
        <SurfaceRenderer
          surface={surface}
          data={{
            rows: [
              { id: 1, name: "Alpha" },
              { id: 3, name: "Delta" },
            ],
          }}
          onReply={onReply}
        />,
      );
      fireEvent.doubleClick(screen.getByText("Delta"));
      fireEvent.change(screen.getByLabelText("Edit label[1]"), { target: { value: "Epsilon" } });
      fireEvent.keyDown(screen.getByLabelText("Edit label[1]"), { key: "Enter" });
      rerender(
        <SurfaceRenderer
          surface={surface}
          data={{
            rows: [
              { id: 1, name: "Alpha" },
              { id: 4, name: "Zeta" },
            ],
          }}
          onReply={onReply}
        />,
      );
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      const shown = () =>
        within(detached)
          .getAllByRole("listitem")
          .map((li) => li.textContent);
      expect(shown()).toEqual([
        expect.stringContaining("@label[1]“Beta” to “Gamma”"),
        expect.stringContaining("@label[1]“Delta” to “Epsilon”"),
      ]);

      fireEvent.click(within(detached).getAllByRole("button", { name: "Discard" })[1] as HTMLElement);
      expect(shown()).toEqual([expect.stringContaining("@label[1]“Beta” to “Gamma”")]);
    });

    it("keeps the item that stayed at its index, and detaches the other, when two land on one item", () => {
      const onReply = vi.fn();
      const same = { id: 1, name: "Beta" };
      const view = render(<SurfaceRenderer surface={surface} data={{ rows: [same, same] }} onReply={onReply} />);
      for (const [i, value] of ["Gamma", "Delta"].entries()) {
        fireEvent.doubleClick(screen.getAllByText("Beta")[0] as HTMLElement);
        fireEvent.change(screen.getByLabelText(`Edit label[${i}]`), { target: { value } });
        fireEvent.keyDown(screen.getByLabelText(`Edit label[${i}]`), { key: "Enter" });
      }

      view.rerender(<SurfaceRenderer surface={surface} data={{ rows: [same] }} onReply={onReply} />);
      const detached = screen.getByRole("region", { name: "Detached comments and edits" });
      expect(within(detached).getByRole("listitem").textContent).toContain("@label[1]“Beta” to “Delta”");
      fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
      expect(onReply.mock.calls[0]?.[0].edits).toEqual([{ target: "label[0]", before: "Beta", after: "Gamma" }]);
    });
  });

  it("names an item inside nested each loops by both indexes", () => {
    const dsl = `
      surface "groups" title="Groups" wait=true {
        each in=$data.groups { each in=$item { text id="name" $item } }
      }
    `;
    render(<SurfaceRenderer dsl={dsl} data={{ groups: [["a"], ["b", "c"]] }} onReply={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Comment/i }));
    expect(
      screen.getAllByRole("button", { name: /^Comment on name/ }).map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Comment on name[0][0]", "Comment on name[1][0]", "Comment on name[1][1]"]);
  });

  it("shows a list or object bound to a code body as its JSON", () => {
    const dsl = 'surface "bound-json" title="Bound" { code id="cfg" lang=json value=$data.config }';
    const { container } = render(<SurfaceRenderer dsl={dsl} data={{ config: { retries: 3, tags: ["a"] } }} />);
    const lines = [...container.querySelectorAll(".kd-surf-pre")].map((pre) => pre.textContent ?? "").join("");
    expect(lines).toContain('"retries": 3');
    expect(lines).not.toContain("[object Object]");
  });

  it("switches between Previous, Current, and Diff views and lists removed nodes", () => {
    const v1 = parseAndValidateSurface('surface "s" title="S" { text id="keep" "Old"\n text id="gone" "Removed copy" }')
      .surface!;
    const v2 = parseAndValidateSurface('surface "s" title="S" { text id="keep" "New"\n text id="fresh" "Added copy" }')
      .surface!;

    render(<SurfaceRenderer surface={v2} previousSurface={v1} />);

    fireEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(screen.getByText(/\+1 added · 1 changed · -1 removed/)).toBeTruthy();
    expect(screen.getByText(/Removed: @gone/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByText(/Viewing previous revision/)).toBeTruthy();
    expect(screen.getByText("Removed copy")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Current" }));
    expect(screen.getByText("Added copy")).toBeTruthy();
  });

  it("doesn't count the surface as added when a revision changes its id", () => {
    const v1 = parseAndValidateSurface('surface "s" title="S" { text id="keep" "Same" }').surface!;
    const v2 = parseAndValidateSurface('surface "s-v2" title="S" { text id="keep" "Same"\n text id="fresh" "New" }')
      .surface!;

    render(<SurfaceRenderer surface={v2} previousSurface={v1} />);

    fireEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(screen.getByText(/\+1 added · 0 changed · -0 removed/)).toBeTruthy();
  });

  it("supports double-click inline editing on text, button, and card plus disclosure and sparkline primitives", () => {
    const onReply = vi.fn();
    const dsl = `
      surface "mockup-v2" title="Mockup" slot=stage wait=true {
        card id="hero-card" title="Old Card" editable=true {
          text id="copy" "Line one\\nLine two" editable=true
          button id="cta" label="Save" variant=primary editable=true on-click=emit("save")
        }
        disclosure title="Latency details" open=true {
          sparkline values=$data.ms label="p95" kind=bar
        }
      }
    `;
    render(<SurfaceRenderer dsl={dsl} data={{ ms: [10, 25, 18] }} onReply={onReply} />);

    fireEvent.doubleClick(screen.getByText("Old Card"));
    fireEvent.change(screen.getByLabelText("Edit hero-card"), { target: { value: "New Card" } });
    fireEvent.keyDown(screen.getByLabelText("Edit hero-card"), { key: "Enter" });

    fireEvent.doubleClick(screen.getByText(/Line one/));
    const textarea = screen.getByLabelText("Edit copy");
    expect(textarea.tagName).toBe("TEXTAREA");
    fireEvent.change(textarea, { target: { value: "Updated\nCopy" } });
    fireEvent.blur(textarea);

    fireEvent.doubleClick(screen.getByRole("button", { name: "Save" }));
    fireEvent.change(screen.getByLabelText("Edit cta"), { target: { value: "Publish" } });
    fireEvent.keyDown(screen.getByLabelText("Edit cta"), { key: "Enter" });

    expect(screen.getByText("Latency details")).toBeTruthy();
    expect(screen.getByRole("img", { name: "p95: 10, 25, 18" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Send/i }));
    expect(onReply).toHaveBeenCalledTimes(1);
    const dslText = onReply.mock.calls[0]?.[1] as string;
    expect(dslText).toContain('edit @hero-card "Old Card" -> "New Card"');
    expect(dslText).toContain('edit @cta "Save" -> "Publish"');
  });
});

describe("a mockup linked to its source", () => {
  const dsl = `
    surface "head" title="Head" slot=stage wait=true {
      frame source="src/window/Head.tsx:12" {
        text id="title" "Head" editable=true
        part "meta" source="src/window/Meta.tsx" { text "3 active" }
      }
    }
  `;

  it("opens the file a frame or part names", () => {
    const onHostAction = vi.fn();
    render(<SurfaceRenderer dsl={dsl} onHostAction={onHostAction} />);
    const link = screen.getByRole("button", { name: "Open src/window/Head.tsx:12 in Antigravity" });
    expect(link.textContent).toBe("Head.tsx:12");
    fireEvent.click(link);
    expect(onHostAction).toHaveBeenLastCalledWith("open-file", ["src/window/Head.tsx:12"]);
    fireEvent.click(screen.getByRole("button", { name: "Open src/window/Meta.tsx in Antigravity" }));
    expect(onHostAction).toHaveBeenLastCalledWith("open-file", ["src/window/Meta.tsx"]);
  });

  it("only names the file where nothing can open it, as in History", () => {
    render(<SurfaceRenderer dsl={dsl} readOnly />);
    expect(screen.getByText("Head.tsx:12")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Antigravity/ })).toBeNull();
  });

  it("doesn't open a path Claude is still writing", () => {
    render(<SurfaceRenderer dsl={'surface "s" {\n  frame source="src/win'} streaming onHostAction={vi.fn()} />);
    expect(screen.getByText("win")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Antigravity/ })).toBeNull();
  });

  it("doesn't mark a mockup changed when only its source line moved", () => {
    const at = (line: number) =>
      parseAndValidateSurface(`surface "s" { frame id="f" source="src/a.tsx:${line}" { text "Head" } }`).surface!;
    const { container } = render(<SurfaceRenderer surface={at(9)} previousSurface={at(1)} />);
    fireEvent.click(screen.getByRole("button", { name: "Diff" }));
    expect(container.querySelector("[data-diff]")).toBeNull();
    expect(screen.getByText(/0 changed/)).toBeTruthy();
  });

  it("sends the file behind an edit with the reply", () => {
    const onReply = vi.fn();
    render(<SurfaceRenderer dsl={dsl} onReply={onReply} />);
    fireEvent.doubleClick(screen.getByText("Head", { selector: "[data-editable]" }));
    fireEvent.change(screen.getByLabelText("Edit title"), { target: { value: "Sidebar" } });
    fireEvent.keyDown(screen.getByRole("region", { name: "Head" }), { key: "Enter", metaKey: true });
    expect(onReply.mock.calls[0]?.[1]).toContain('source @title "src/window/Head.tsx:12"');
  });
});

describe("surface controls and layout primitives", () => {
  const node = (container: HTMLElement, id: string) => container.querySelector(`[data-node-id="${id}"]`) as HTMLElement;

  it("writes a control bound to a nested $ui path there, and keeps its siblings", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`surface "form" title="Form" {
          toggle bind=$ui.show.done label="Done"
          input bind=$ui.show.name label="Name"
          text id="echo-name" value=$ui.show.name
        }`}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "vane" } });
    const done = screen.getByRole<HTMLInputElement>("switch", { name: "Done" });
    fireEvent.click(done);
    expect(done.checked).toBe(true);
    expect(node(container, "echo-name").textContent).toBe("vane");
  });

  it("writes toggle, select, slider, input and textarea back to $ui", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`surface "form" title="Form" wait=false {
          state { on=false, env="dev", n=3, name="", note="" }
          toggle bind=$ui.on label="Enabled"
          select bind=$ui.env options=["dev", "prod"] label="Env"
          slider bind=$ui.n min=1 max=9 step=2 label="Count"
          input bind=$ui.name label="Name"
          input bind=$ui.note multiline=true label="Note"
          text id="echo-on" value=$ui.on
          text id="echo-env" value=$ui.env
          text id="echo-n" value=$ui.n
          text id="echo-name" value=$ui.name
          text id="echo-note" value=$ui.note
        }`}
      />,
    );
    const echo = (key: string) => node(container, `echo-${key}`).textContent;

    fireEvent.click(screen.getByRole("switch", { name: "Enabled" }));
    expect(echo("on")).toBe("true");
    fireEvent.change(screen.getByRole("combobox", { name: "Env" }), { target: { value: "prod" } });
    expect(echo("env")).toBe("prod");
    fireEvent.change(screen.getByRole("slider"), { target: { value: "7" } });
    expect(echo("n")).toBe("7");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "vane" } });
    expect(echo("name")).toBe("vane");
    const note = screen.getByLabelText("Note");
    expect(note.tagName).toBe("TEXTAREA");
    fireEvent.change(note, { target: { value: "two\nlines" } });
    expect(echo("note")).toBe("two\nlines");
  });

  it("leaves a control bound to $data showing the data, which only Claude changes", () => {
    const onReply = vi.fn();
    render(
      <SurfaceRenderer
        dsl={'surface "ro" title="RO" wait=true { toggle bind=$data.on label="Enabled" }'}
        data={{ on: true }}
        onReply={onReply}
      />,
    );
    const box = screen.getByRole("switch", { name: "Enabled" }) as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^Send/ }));
    expect(onReply.mock.lastCall?.[0]).toEqual({ surfaceId: "ro" });
  });

  it("colours an approval by its risk", () => {
    render(
      <SurfaceRenderer
        dsl={`surface "ok" title="OK" wait=false {
          approval tool="Delete" risk=high { text "a" }
          approval tool="Read" risk=low { text "b" }
          approval tool="Edit" { text "c" }
        }`}
      />,
    );
    const tone = (tool: string, label: string) =>
      within(screen.getByRole("region", { name: `Approve ${tool}` }))
        .getByText(label)
        .getAttribute("data-tone");
    expect(tone("Delete", "high risk")).toBe("danger");
    expect(tone("Read", "low risk")).toBe("ok");
    expect(tone("Edit", "medium risk")).toBe("warn");
  });

  it("draws an icon for its name, for an older name, and a dot for a name it doesn't know, never the name", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`surface "i" title="I" wait=false {
          icon id="lucide" "circle-question-mark"
          icon id="older" "help-circle"
          icon id="unknown" "constructor"
          list { row id="row" title="Tests" icon="flask-conical" }
          button id="button" "Build" icon="hammer"
        }`}
      />,
    );
    const drawn = (id: string) => node(container, id).querySelector("svg");
    expect(drawn("lucide")?.innerHTML).toBe(drawn("older")?.innerHTML);
    expect(drawn("lucide")?.innerHTML).not.toBe(drawn("unknown")?.innerHTML);
    expect(drawn("unknown")).toBeTruthy();
    for (const id of ["lucide", "older", "unknown"]) expect(node(container, id).textContent).toBe("");
    expect(drawn("row")).toBeTruthy();
    expect(node(container, "row").textContent).toBe("Tests");
    expect(drawn("button")).toBeTruthy();
    expect(node(container, "button").textContent).toBe("Build");
  });

  it("keeps a grid between 1 and 6 columns and a split between 15% and 85%", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`surface "l" title="L" wait=false {
          grid id="none" cols=0 { text "a" }
          grid id="many" cols=9 { text "b" }
          grid id="unset" { text "c" }
          split id="thin" ratio=0.05 { text "d"\n text "e" }
          split id="wide" ratio=0.99 { text "f"\n text "g" }
          split id="half" { text "h"\n text "i" }
        }`}
      />,
    );
    const set = (id: string, name: string) => node(container, id).style.getPropertyValue(name);
    expect(["none", "many", "unset"].map((id) => set(id, "--cols"))).toEqual(["1", "6", "2"]);
    expect(["thin", "wide", "half"].map((id) => set(id, "--split"))).toEqual(["15%", "85%", "50%"]);
  });

  it("says why a list with no rows is empty", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={'surface "e" title="E" wait=false { list id="named" empty="No runs yet" {}\n list id="plain" {} }'}
      />,
    );
    expect(node(container, "named").textContent).toBe("No runs yet");
    expect(node(container, "plain").textContent).toBe("Nothing to show");
  });

  it.each([
    ["ms", ["5", "20", "9"], ["5", "9", "20"]],
    ["-ms", ["5", "20", "9"], ["20", "9", "5"]],
    ["-", ["5", "20", "9"], ["5", "20", "9"]],
    ["", ["5", "20", "9"], ["5", "20", "9"]],
  ])("sorts a table by the $ui sort spec '%s'", (sort, ms, shown) => {
    render(
      <SurfaceRenderer
        dsl={`surface "t" title="T" wait=false {
          state { sort="${sort}" }
          table from=$data.rows cols=["ms"] sort=$ui.sort
        }`}
        data={{ rows: ms.map((n) => ({ ms: Number(n) })) }}
      />,
    );
    expect(screen.getAllByRole("cell").map((td) => td.textContent)).toEqual(shown);
  });

  it("writes a header click back to the bound sort spec, descending with a leading minus", () => {
    const { container } = render(
      <SurfaceRenderer
        dsl={`surface "t" title="T" wait=false {
          state { sort="ms" }
          table from=$data.rows cols=["ms"] sort=$ui.sort
          text id="spec" value=$ui.sort
        }`}
        data={{ rows: [{ ms: 5 }, { ms: 20 }] }}
      />,
    );
    const header = screen.getByRole("columnheader", { name: /ms/ });
    fireEvent.click(within(header).getByRole("button"));
    expect(node(container, "spec").textContent).toBe("-ms");
    expect(header.getAttribute("aria-sort")).toBe("descending");
    fireEvent.click(within(header).getByRole("button"));
    expect(node(container, "spec").textContent).toBe("ms");
    expect(header.getAttribute("aria-sort")).toBe("ascending");
  });
});

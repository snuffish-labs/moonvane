import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { folderSettings } from "../../src/claude-code/folder-settings.js";
import {
  describeTemplate,
  duplicateTemplate,
  listKit,
  listOwn,
  moveTemplate,
  readSurfaceKit,
  readTemplate,
  renameTemplate,
  saveTemplate,
  templateProblem,
  withoutMacros,
  writeTemplate,
} from "../../src/surfaces/kit.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
  const cwd = mkdtempSync(join(tmpdir(), "kd-kit-"));
  dirs.push(cwd);
  mkdirSync(join(cwd, ".moonvane/surfaces"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(cwd, ".moonvane/surfaces", name), text);
  return cwd;
}

/** A folder of the user's own templates. */
function library(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "kd-library-"));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  return dir;
}

/** What a session reads in a trusted folder whose user has no templates of their own. */
const TOLD = { untold: [], used: [], most: 20, offer: false };
const projectKit = (cwd: string) => readSurfaceKit(cwd, null, TOLD);
const NO_OWN = { ownProblems: [], listsOwn: false };

describe("readSurfaceKit", () => {
  it("lists the tokens with their values and each template by its file and title, not its content", () => {
    const { prompt, problems } = projectKit(
      project({
        "tokens.kdl": 'tokens {\n  --brand "#0a7"\n  --gap "12px"\n}',
        "release-gate.kdl": 'surface "gate" title="Release gate" wait=true { text "Secret detail" }',
        "notes.md": "Not a surface",
      }),
    );
    expect(problems).toEqual([]);
    expect(prompt).toContain('- `--brand` "#0a7"\n- `--gap` "12px"');
    expect(prompt).toContain('- `.moonvane/surfaces/release-gate.kdl`: "Release gate"');
    expect(prompt).not.toContain("Secret detail");
    expect(prompt).not.toContain("notes.md");
  });

  it("lists a template by the name and the use its first comment lines give, and by its title without them", () => {
    const gate = 'surface "gate" title="Release gate" wait=true { text "Go?" }';
    const { prompt, problems } = projectKit(
      project({
        "a-both.kdl": `# template: Go or no go\n# when: Before a release, to decide with the checks in view.\n# $data: {"open":2}\n${gate}`,
        "b-name.kdl": `#template:  Only "a" name  \r\n\n${gate}`,
        "c-use.kdl": `# when: After a failed deploy.\n# when: Never this one.\n${gate}`,
        "d-late.kdl": `${gate}\n# template: Too late to count`,
        "e-none.kdl": gate,
        "f-after.kdl": `// Kept by the web team.\n  # template: After a note\n${gate}`,
      }),
    );
    expect(problems).toEqual([]);
    const lines = prompt?.split("\n").filter((line) => line.startsWith("- `.moonvane/surfaces/"));
    expect(lines).toEqual([
      '- `.moonvane/surfaces/a-both.kdl`: "Go or no go", for "Before a release, to decide with the checks in view."',
      '- `.moonvane/surfaces/b-name.kdl`: "Only \\"a\\" name"',
      '- `.moonvane/surfaces/c-use.kdl`: "Release gate", for "After a failed deploy."',
      '- `.moonvane/surfaces/d-late.kdl`: "Release gate"',
      '- `.moonvane/surfaces/e-none.kdl`: "Release gate"',
      '- `.moonvane/surfaces/f-after.kdl`: "After a note"',
    ]);
  });

  it("cuts a long line on what a template is for, as it cuts a title", () => {
    const text = `# when: ${"x".repeat(300)}\nsurface "gate" title="Gate" { text "Go?" }`;
    const line =
      projectKit(project({ "gate.kdl": text }))
        .prompt?.split("\n")
        .at(-1) ?? "";
    expect(line).toBe(`- \`.moonvane/surfaces/gate.kdl\`: "Gate", for "${"x".repeat(119)}…"`);
  });

  it("lists each macro by its name and params, and lets templates use them", () => {
    const macros = 'define "stat" params=["label", "value"] { card title=$param.label { text $param.value } }';
    const gate = 'surface "gate" title="Gate" { stat label="Open" value=1 }';
    const kit = projectKit(project({ "macros.kdl": macros, "gate.kdl": gate }));
    expect(kit.problems).toEqual([]);
    expect(kit.prompt).toContain("- `stat label= value=`");
    expect(kit.prompt).toContain('gate.kdl`: "Gate"');
    expect(kit.prompt).not.toContain("card title");
    expect([...kit.macros.keys()]).toEqual(["stat"]);
  });

  it("uses none of the macros when one is wrong, and says where", () => {
    const kit = projectKit(project({ "macros.kdl": 'define "ok" { text "x" }\ndefine "bad" { html "x" }' }));
    expect(kit).toEqual({
      macros: new Map(),
      prompt: null,
      problems: [".moonvane/surfaces/macros.kdl: 2:16 Unknown primitive 'html'"],
      ...NO_OWN,
    });
  });

  it("says nothing for a folder without a kit", () => {
    const none = { macros: new Map(), prompt: null, problems: [], ...NO_OWN };
    expect(projectKit(project({}))).toEqual(none);
    expect(projectKit(join(tmpdir(), "kd-no-such-folder"))).toEqual(none);
  });

  it("leaves out a file it can't use, with its line, and keeps the others", () => {
    const { prompt, problems } = projectKit(
      project({
        "tokens.kdl": 'tokens {\n  --gap 12 "px"\n}',
        "broken.kdl": 'surface "x" title="X" {\n  nonsense "y"\n}',
        "good.kdl": 'surface "good" title="Good" { text "Hi" }',
      }),
    );
    expect(problems).toEqual([
      expect.stringMatching(/^\.moonvane\/surfaces\/tokens\.kdl: 2:/),
      expect.stringMatching(/^\.moonvane\/surfaces\/broken\.kdl: 2:/),
    ]);
    expect(prompt).toContain("good.kdl");
    expect(prompt).not.toContain("broken.kdl");
    expect(prompt).not.toContain("--gap");
  });

  it("names a long token without its value, since a cut one would be copied broken", () => {
    const { prompt } = projectKit(project({ "tokens.kdl": `tokens { --shadow "${"0 1px 2px, ".repeat(20)}" }` }));
    expect(prompt).toContain("- `--shadow`: long, so read it in `.moonvane/surfaces/tokens.kdl`");
  });

  it("asks for quotes around a value the DSL reads as a call", () => {
    const { prompt, problems } = projectKit(project({ "tokens.kdl": "tokens {\n  --brand rgb(1, 2, 3)\n}" }));
    expect(prompt).toBeNull();
    expect(problems).toEqual([expect.stringMatching(/tokens\.kdl: 2:\d+ The value of --brand needs quotes/)]);
  });

  it("says when the folder can't be read, instead of stopping the session", () => {
    const cwd = mkdtempSync(join(tmpdir(), "kd-kit-"));
    dirs.push(cwd);
    mkdirSync(join(cwd, ".moonvane"));
    symlinkSync("surfaces", join(cwd, ".moonvane/surfaces"));
    const problem = expect.stringMatching(/^\.moonvane\/surfaces: ELOOP/);
    expect(projectKit(cwd)).toEqual({ macros: new Map(), prompt: null, problems: [problem], ...NO_OWN });
    expect(folderSettings(cwd)).toMatchObject({ files: [".moonvane/surfaces"], unreadable: [problem] });
  });

  it("takes only a tokens block in tokens.kdl", () => {
    const { prompt, problems } = projectKit(project({ "tokens.kdl": 'text "Hello"' }));
    expect(prompt).toBeNull();
    expect(problems).toEqual([expect.stringContaining("nothing else")]);
  });

  it("keeps the index short: at most 20 templates and 40 tokens, a long title cut, and how many more there are", () => {
    const files: Record<string, string> = {
      "tokens.kdl": `tokens {\n${Array.from({ length: 45 }, (_, i) => `  --t${i} "${i}px"`).join("\n")}\n}`,
    };
    for (let i = 10; i < 33; i++) files[`t${i}.kdl`] = `surface "t${i}" title="${"Long ".repeat(100)}" { text "Hi" }`;
    const { prompt } = projectKit(project(files));
    expect(prompt?.match(/surfaces\/t\d+\.kdl/g)).toHaveLength(20);
    expect(prompt?.match(/^- `--t/gm)).toHaveLength(40);
    expect(prompt).toContain("and 3 more");
    expect(prompt).toContain("and 5 more");
    expect(prompt?.length).toBeLessThan(6000);
  });
});

describe("the user's own templates", () => {
  const late =
    '# template: Late orders by week\n# when: To see which weeks ran late.\nsurface "late" title="Late" { text "Hi" }';
  const ships = 'surface "ships" title="How an order ships" { text "Packed, then sent" }';

  it("are listed in a folder without a kit, and in one the user doesn't trust, by the name Claude asks for them by", () => {
    const own = library({ "late-orders.kdl": late, "ships.kdl": ships, "notes.md": "Not a surface" });
    for (const cwd of [project({}), null]) {
      const kit = readSurfaceKit(cwd, own, TOLD);
      expect(kit).toMatchObject({ problems: [], ownProblems: [], listsOwn: true });
      expect(kit.prompt).toMatch(/^### The user's own templates\n\n.*`surface_template`/);
      expect(kit.prompt?.split("\n").filter((line) => line.startsWith("- "))).toEqual([
        '- `late-orders.kdl`: "Late orders by week", for "To see which weeks ran late."',
        '- `ships.kdl`: "How an order ships"',
      ]);
      expect(kit.prompt).not.toContain("Packed, then sent");
    }
  });

  it("come after the project's, and the limit of 20 holds for both together", () => {
    const files: Record<string, string> = {};
    for (let i = 10; i < 28; i++) files[`p${i}.kdl`] = `surface "p${i}" title="Project ${i}" { text "Hi" }`;
    const own = library({ "a.kdl": ships, "b.kdl": late, "c.kdl": ships, "d.kdl": ships });
    const { prompt = "" } = readSurfaceKit(project(files), own, TOLD);
    const lines = prompt?.split("\n").filter((line) => line.startsWith("- ")) ?? [];
    expect(lines).toHaveLength(21);
    expect(lines.slice(0, 18).every((line) => line.startsWith("- `.moonvane/surfaces/p"))).toBe(true);
    expect(lines.slice(18)).toEqual([
      '- `a.kdl`: "How an order ships"',
      '- `b.kdl`: "Late orders by week", for "To see which weeks ran late."',
      "- and 2 more, which this list has no room for",
    ]);
    files["p28.kdl"] = files["p29.kdl"] = 'surface "p" title="Project" { text "Hi" }';
    expect(readSurfaceKit(project(files), own, TOLD)).toMatchObject({ listsOwn: false });
  });

  it("give the room to the ones used last when there are more than the most, on either shelf", () => {
    const cwd = project({ "p1.kdl": ships, "p2.kdl": ships, "p3.kdl": late });
    const own = library({ "a.kdl": ships, "b.kdl": ships, "c.kdl": late });
    const used = [join(own, "c.kdl"), join(cwd, ".moonvane/surfaces/p3.kdl"), join(own, "gone.kdl")];
    const files = (most: number) =>
      (readSurfaceKit(cwd, own, { ...TOLD, used, most }).prompt ?? "")
        .split("\n")
        .filter((line) => line.startsWith("- "))
        .map((line) => /^- `(?:\.moonvane\/surfaces\/)?([\w.]+)`/.exec(line)?.[1] ?? line);
    // With room for all, when each was used changes nothing.
    expect(files(6)).toEqual(["p1.kdl", "p2.kdl", "p3.kdl", "a.kdl", "b.kdl", "c.kdl"]);
    expect(files(4)).toEqual(["p3.kdl", "p1.kdl", "p2.kdl", "c.kdl", "- and 2 more, which this list has no room for"]);
    expect(files(1)).toEqual(["c.kdl", "- and 2 more, which this list has no room for"]);
  });

  it("are none in a prompt that is to list no template, where the kit's tokens and macros still are", () => {
    const cwd = project({
      "tokens.kdl": 'tokens {\n  --brand "#0a7"\n}',
      "macros.kdl": 'define "stat" params=["value"] { text $param.value }',
      "gate.kdl": ships,
    });
    const kit = readSurfaceKit(cwd, library({ "ships.kdl": ships }), { ...TOLD, most: 0 });
    expect(kit).toMatchObject({ problems: [], ...NO_OWN });
    expect(kit.macros.has("stat")).toBe(true);
    expect(kit.prompt).toContain('- `--brand` "#0a7"');
    expect(kit.prompt).toContain("- `stat value=`");
    expect(kit.prompt).not.toContain(".kdl`:");
    expect(kit.prompt).not.toContain("more");
  });

  it("can be offered: the prompt then says once that a surface drawn three times can be saved as one", () => {
    const offer = /^When you draw the same kind of surface a third time .* Save as template\.$/;
    expect(readSurfaceKit(null, null, { ...TOLD, offer: true }).prompt).toMatch(offer);
    expect(readSurfaceKit(null, null, TOLD).prompt).toBeNull();
    const [first, ...rest] = (
      readSurfaceKit(project({ "gate.kdl": ships }), library({ "ships.kdl": ships }), { ...TOLD, offer: true })
        .prompt ?? ""
    ).split("\n\n");
    expect(first).toMatch(offer);
    expect(rest.filter((part) => part.startsWith("### "))).toHaveLength(2);
  });

  it("leave out a broken one with why, and one that needs a macro this project doesn't define", () => {
    const own = library({ "broken.kdl": 'surface "x" title="X" {\n  nonsense "y"\n}', "ships.kdl": ships });
    const stat = 'surface "s" title="Stats" { stat value=1 }';
    writeFileSync(join(own, "stats.kdl"), stat);
    const without = readSurfaceKit(null, own, TOLD);
    expect(without.ownProblems).toEqual([
      "broken.kdl: 2:3 Unknown primitive 'nonsense'",
      expect.stringMatching(/^stats\.kdl: 1:\d+ Unknown primitive 'stat'/),
    ]);
    expect(without.problems).toEqual([]);
    expect(without.prompt).toContain("ships.kdl");
    expect(without.prompt).not.toContain("broken.kdl");
    const withMacro = readSurfaceKit(
      project({ "macros.kdl": 'define "stat" params=["value"] { text $param.value }' }),
      own,
      TOLD,
    );
    expect(withMacro.prompt).toContain('- `stats.kdl`: "Stats"');
  });

  it("leave out what the user keeps from Claude, on either shelf, and that takes no room", () => {
    const cwd = project({ "gate.kdl": 'surface "gate" title="Release gate" { text "Go?" }', "old.kdl": ships });
    const own = library({ "late-orders.kdl": late, "ships.kdl": ships });
    const untold = [join(cwd, ".moonvane/surfaces/old.kdl"), join(own, "ships.kdl"), join(own, "gate.kdl")];
    const { prompt } = readSurfaceKit(cwd, own, { ...TOLD, untold });
    expect(prompt?.split("\n").filter((line) => line.startsWith("- "))).toEqual([
      '- `.moonvane/surfaces/gate.kdl`: "Release gate"',
      '- `late-orders.kdl`: "Late orders by week", for "To see which weeks ran late."',
    ]);
    expect(
      readSurfaceKit(null, own, { ...TOLD, untold: [join(own, "late-orders.kdl"), join(own, "ships.kdl")] }),
    ).toEqual({
      macros: new Map(),
      prompt: null,
      problems: [],
      ...NO_OWN,
    });
  });

  it("says when their folder can't be read, and nothing when there is none yet", () => {
    const own = library({});
    symlinkSync("loop", join(own, "loop"));
    expect(readSurfaceKit(null, join(own, "loop"), TOLD).ownProblems).toEqual([
      expect.stringMatching(/^Your own templates: ELOOP/),
    ]);
    expect(readSurfaceKit(null, join(own, "none"), TOLD)).toMatchObject({ prompt: null, ownProblems: [] });
  });

  it("hand Claude one template's source by its file name, and nothing else of the folder or outside it", () => {
    const own = library({ "late-orders.kdl": late, "notes.md": "Not a surface" });
    const outside = join(library({ "outside.kdl": ships }), "outside.kdl");
    mkdirSync(join(own, "deep.kdl"));
    symlinkSync(outside, join(own, "link.kdl"));
    expect(readTemplate(own, "late-orders.kdl")).toBe(late);
    for (const file of ["notes.md", "deep.kdl", relative(own, outside), "link.kdl", "none.kdl", outside])
      expect(() => readTemplate(own, file)).toThrow(`There is no template \`${file}\``);
  });

  it("leave a link out of the prompt and say why, since Claude can't get its source, and list it so in the window", () => {
    const own = library({ "late-orders.kdl": late });
    const outside = join(library({ "outside.kdl": ships }), "outside.kdl");
    symlinkSync(outside, join(own, "link.kdl"));
    symlinkSync(outside, join(own, "untold-link.kdl"));
    const kit = readSurfaceKit(null, own, { ...TOLD, untold: [join(own, "untold-link.kdl")] });
    const why = "It is a link, and MoonVane reads only a file that is itself in the folder";
    expect(kit.ownProblems).toEqual([`link.kdl: ${why}`]);
    expect(kit.prompt).toContain("late-orders.kdl");
    expect(kit.prompt).not.toContain("link.kdl");
    expect(listOwn(own).templates.map((t) => [t.file, t.name, t.problem?.message ?? null])).toEqual([
      ["late-orders.kdl", "Late orders by week", null],
      ["link.kdl", "link.kdl", why],
      ["untold-link.kdl", "untold-link.kdl", why],
    ]);
    const cwd = project({ "gate.kdl": ships });
    symlinkSync(outside, join(cwd, ".moonvane/surfaces/link.kdl"));
    expect(listKit(cwd).templates.map((t) => [t.file, t.problem?.message ?? null])).toEqual([
      ["gate.kdl", null],
      ["link.kdl", why],
    ]);
  });
});

describe("the window's list of a shelf", () => {
  const late =
    '# template: Late orders by week\n# when: To see which weeks ran late.\nsurface "late" title="Late" { text "Hi" }';

  it("has every template of a kit with its name, use and age, and the kit's macros and tokens", () => {
    const cwd = project({
      "late-orders.kdl": late,
      "ships.kdl": 'surface "ships" title="How an order ships" { stat value=1 }',
      "macros.kdl": 'define "stat" params=["value"] { text $param.value }',
      "tokens.kdl": 'tokens {\n  --brand "#0a7"\n}',
      "notes.md": "Not a surface",
    });
    const kit = listKit(cwd);
    expect(kit).toEqual({
      templates: [
        {
          file: "late-orders.kdl",
          name: "Late orders by week",
          when: "To see which weeks ran late.",
          changed: expect.any(Number),
          problem: null,
        },
        { file: "ships.kdl", name: "How an order ships", when: null, changed: expect.any(Number), problem: null },
      ],
      macros: [{ name: "stat", params: ["value"] }],
      // As the file has them, for the window to draw with.
      macrosSource: 'define "stat" params=["value"] { text $param.value }',
      tokens: [{ name: "--brand", value: "#0a7" }],
      problems: [],
    });
    expect(Math.abs((kit.templates[0]?.changed ?? 0) - Date.now())).toBeLessThan(60_000);
  });

  it("lists a file with an error by what is wrong and where, under the name it gives itself", () => {
    const cwd = project({
      "broken.kdl": '# template: Returns by reason\nsurface "x" title="X" {\n  nonsense "y"\n}',
      "empty.kdl": "",
      "macros.kdl": 'define "bad" { html "x" }',
    });
    mkdirSync(join(cwd, ".moonvane/surfaces/folder.kdl"));
    symlinkSync("gone.kdl", join(cwd, ".moonvane/surfaces/link.kdl"));
    const { templates, problems, macros, macrosSource } = listKit(cwd);
    expect(templates.map(({ file, name, problem }) => [file, name, problem])).toEqual([
      ["broken.kdl", "Returns by reason", { message: "Unknown primitive 'nonsense'", line: 3, col: 3 }],
      ["empty.kdl", "empty.kdl", expect.objectContaining({ line: 1, col: 1 })],
      // Also a link to nothing: it says that it is a link, and nothing is read through it.
      ["link.kdl", "link.kdl", expect.objectContaining({ message: expect.stringMatching(/^It is a link/) })],
    ]);
    expect(problems).toEqual([
      expect.stringMatching(/^\.moonvane\/surfaces\/macros\.kdl: 1:\d+ Unknown primitive 'html'/),
    ]);
    expect(macros).toEqual([]);
    // A file with a mistake isn't handed on: the window draws only with what could be read.
    expect(macrosSource).toBeUndefined();
  });

  it("has your own templates, checked without any project's macros, and says when the folder can't be read", () => {
    const own = library({ "late-orders.kdl": late, "stats.kdl": 'surface "s" title="Stats" { stat value=1 }' });
    expect(listOwn(own)).toEqual({
      templates: [
        expect.objectContaining({ file: "late-orders.kdl", name: "Late orders by week", problem: null }),
        expect.objectContaining({ file: "stats.kdl", name: "Stats", problem: expect.objectContaining({ line: 1 }) }),
      ],
      problem: null,
    });
    expect(listOwn(join(own, "none"))).toEqual({ templates: [], problem: null });
    symlinkSync("loop", join(own, "loop"));
    expect(listOwn(join(own, "loop"))).toEqual({ templates: [], problem: expect.stringMatching(/ELOOP/) });
  });
});

describe("saveTemplate", () => {
  const surface = (title: string) => `surface "s" title=${JSON.stringify(title)} { text "Hi" }`;
  const kit = (cwd: string) => join(cwd, ".moonvane/surfaces");

  it("saves a surface as a template the next session's prompt lists", () => {
    const cwd = mkdtempSync(join(tmpdir(), "kd-kit-"));
    dirs.push(cwd);
    const file = saveTemplate(kit(cwd), surface("Välj en cache: Redis?"), null);
    expect(file).toBe("valj-en-cache-redis.kdl");
    expect(readFileSync(join(kit(cwd), file), "utf8")).toBe(surface("Välj en cache: Redis?"));
    expect(projectKit(cwd).prompt).toContain('`.moonvane/surfaces/valj-en-cache-redis.kdl`: "Välj en cache: Redis?"');
  });

  it("never writes over a file or takes the tokens' name, on either shelf", () => {
    const cwd = project({ "cache.kdl": "mine" });
    expect(saveTemplate(kit(cwd), surface("Cache"), null)).toBe("cache-2.kdl");
    expect(saveTemplate(kit(cwd), surface("Cache"), null)).toBe("cache-3.kdl");
    expect(saveTemplate(kit(cwd), surface("Tokens"), null)).toBe("tokens-2.kdl");
    expect(saveTemplate(library({}), surface("Macros"), null)).toBe("macros-2.kdl");
    expect(saveTemplate(kit(cwd), surface("../../日本"), null)).toBe("surface.kdl");
    expect(readFileSync(join(kit(cwd), "cache.kdl"), "utf8")).toBe("mine");
  });

  it("refuses source with an error", () => {
    const cwd = project({});
    expect(() => saveTemplate(kit(cwd), 'surface "s" { bogus "x" }', null)).toThrow(/1:\d+ Unknown primitive/);
    expect(() => saveTemplate(kit(cwd), "", null)).toThrow();
  });

  it("names the file after the name it is given, and begins it with that name and what it is for", () => {
    const own = join(library({}), "not-there-yet");
    const dsl = `# $data: {"late":4}\n${surface("Late orders last week")}`;
    const as = { name: "  Late orders\nby week ", when: "To see which weeks ran late." };
    expect(saveTemplate(own, dsl, as)).toBe("late-orders-by-week.kdl");
    expect(readFileSync(join(own, "late-orders-by-week.kdl"), "utf8")).toBe(
      `# template: Late orders by week\n# when: To see which weeks ran late.\n${dsl}`,
    );
    expect(saveTemplate(own, dsl, { name: "Late orders by week", when: " " })).toBe("late-orders-by-week-2.kdl");
    expect(readFileSync(join(own, "late-orders-by-week-2.kdl"), "utf8")).toBe(
      `# template: Late orders by week\n${dsl}`,
    );
    expect(() => saveTemplate(own, dsl, { name: " \n", when: null })).toThrow("A template needs a name");
  });
});

describe("changing a template", () => {
  const body = '// Kept by the shop team.\n# $data: {"late":4}\nsurface "late" title="Late" { text "Hi" }';
  const late = `# template: Late orders by week\n# when: To see which weeks ran late.\n${body}`;
  const text = (dir: string, file: string) => readFileSync(join(dir, file), "utf8");
  const files = (dir: string) => listOwn(dir).templates.map((t) => t.file);

  it("renames it in its first line and in its file's name, and keeps the rest", () => {
    const own = library({ "late-orders.kdl": late, "returns.kdl": "taken", "untitled.kdl": body });
    expect(renameTemplate(own, "late-orders.kdl", "Returns")).toBe("returns-2.kdl");
    expect(text(own, "returns-2.kdl")).toBe(`# template: Returns\n# when: To see which weeks ran late.\n${body}`);
    expect(text(own, "returns.kdl")).toBe("taken");
    expect(files(own)).toEqual(["returns-2.kdl", "returns.kdl", "untitled.kdl"]);
    // A name that gives the file it has, or the one its number stands in for, changes the line alone.
    expect(renameTemplate(own, "returns-2.kdl", "RETURNS!")).toBe("returns-2.kdl");
    expect(text(own, "returns-2.kdl")).toMatch(/^# template: RETURNS!\n# when/);
    expect(renameTemplate(own, "untitled.kdl", "Late orders")).toBe("late-orders.kdl");
    expect(text(own, "late-orders.kdl")).toBe(`# template: Late orders\n${body}`);
    expect(() => renameTemplate(own, "late-orders.kdl", "  ")).toThrow("A template needs a name");
    expect(readdirSync(own).sort()).toEqual(["late-orders.kdl", "returns-2.kdl", "returns.kdl"]);
  });

  it("says what it is for, says something else, and takes it back", () => {
    const own = library({ "late-orders.kdl": late, "untitled.kdl": body });
    describeTemplate(own, "late-orders.kdl", "When a week\nran late.");
    expect(text(own, "late-orders.kdl")).toBe(
      `# template: Late orders by week\n# when: When a week ran late.\n${body}`,
    );
    describeTemplate(own, "late-orders.kdl", null);
    expect(text(own, "late-orders.kdl")).toBe(`# template: Late orders by week\n${body}`);
    describeTemplate(own, "untitled.kdl", "For the Monday meeting.");
    expect(text(own, "untitled.kdl")).toBe(`# when: For the Monday meeting.\n${body}`);
  });

  it("writes new source over it only once what it held is kept, and never over a change it wasn't told of", async () => {
    const own = library({ "late-orders.kdl": late });
    const kept: string[] = [];
    const keep = async (held: string) => {
      // What it held is kept before the file changes.
      expect(text(own, "late-orders.kdl")).toBe(held);
      kept.push(held);
    };
    const next = late.replace('text "Hi"', 'text "Late on Wednesday"');
    expect(await writeTemplate(own, "late-orders.kdl", { was: late, text: next }, keep)).toBeNull();
    expect(text(own, "late-orders.kdl")).toBe(next);
    expect(kept).toEqual([late]);
    // Source with a mistake is written too: the file is the user's text.
    await writeTemplate(own, "late-orders.kdl", { was: next, text: 'surface "late" {' }, keep);
    expect(listOwn(own).templates[0]?.problem).not.toBeNull();
    // Someone changed the file since it was read: it is left, and what it holds now comes back.
    writeFileSync(join(own, "late-orders.kdl"), "theirs");
    expect(await writeTemplate(own, "late-orders.kdl", { was: next, text: "mine" }, keep)).toBe("theirs");
    expect(text(own, "late-orders.kdl")).toBe("theirs");
    // Someone changes it while what it held is being kept.
    const changing = async () => writeFileSync(join(own, "late-orders.kdl"), "theirs again");
    expect(await writeTemplate(own, "late-orders.kdl", { was: "theirs", text: "mine" }, changing)).toBe("theirs again");
    expect(text(own, "late-orders.kdl")).toBe("theirs again");
    writeFileSync(join(own, "late-orders.kdl"), "theirs");
    // The same text again writes nothing and keeps nothing.
    expect(await writeTemplate(own, "late-orders.kdl", { was: "theirs", text: "theirs" }, keep)).toBeNull();
    expect(kept).toHaveLength(2);
    // A copy that can't be kept leaves the file as it is.
    const refuse = async () => Promise.reject(new Error("The trash is full"));
    await expect(writeTemplate(own, "late-orders.kdl", { was: "theirs", text: "mine" }, refuse)).rejects.toThrow(
      "The trash is full",
    );
    expect(text(own, "late-orders.kdl")).toBe("theirs");
    await expect(writeTemplate(own, "gone.kdl", { was: "", text: "mine" }, keep)).rejects.toThrow(
      "There is no template `gone.kdl`",
    );
    expect(readdirSync(own)).toEqual(["late-orders.kdl"]);
  });

  it("keeps the line endings of a file from Windows when its new source comes from a text field", async () => {
    const was = late.replaceAll("\n", "\r\n");
    const own = library({ "late-orders.kdl": was });
    const keep = vi.fn(async () => {});
    await writeTemplate(own, "late-orders.kdl", { was, text: late }, keep);
    expect(keep).not.toHaveBeenCalled();
    await writeTemplate(own, "late-orders.kdl", { was, text: late.replace('"Hi"', '"Late"') }, keep);
    expect(text(own, "late-orders.kdl")).toBe(was.replace('"Hi"', '"Late"'));
  });

  it("says what is wrong with source before it is a template, with the macros of the kit it goes to", () => {
    const row = 'surface "s" title="Orders" { order-row no="1042" }';
    const cwd = project({ "macros.kdl": 'define "order-row" params=["no"] { text $param.no }' });
    expect(templateProblem(cwd, row)).toBeNull();
    // One of the user's own has no kit, so no macros.
    expect(templateProblem(null, row)).toMatchObject({ message: expect.stringContaining("order-row"), line: 1 });
    expect(templateProblem(cwd, 'surface "s" title="Orders" {\n  nonsense "y"\n}')).toMatchObject({ line: 2, col: 3 });
    expect(templateProblem(cwd, "# template: Orders")).toMatchObject({ message: expect.any(String) });
    // A project without a kit has none either.
    expect(templateProblem(library({}), late)).toBeNull();
  });

  it("gives its source to a session without the kit, with the macros it uses turned into primitives", () => {
    const row = 'define "order-row" params=["no"] { card title=$param.no { text $data.note } }';
    const cwd = project({ "macros.kdl": row, "tokens.kdl": 'tokens { --brand "#0a7" }' });
    const begins = '# template: Orders\n\n# when: To see the orders.\n# $data: {"note":"Two late"}\n';
    const uses = `${begins}surface "s" title="Orders" wait=true {\n  tokens { --brand "#c30" }\n  order-row no="1042"\n}\n`;
    expect(templateProblem(null, uses)).not.toBeNull();
    const alone = withoutMacros(cwd, uses);
    expect(templateProblem(null, alone)).toBeNull();
    expect(alone.startsWith(`${begins}surface "s" title="Orders" wait=true {`)).toBe(true);
    expect(alone).toMatch(/card title="1042"[^{]* \{\s*text \$data\.note/);
    // Its own tokens go along. The kit's are only for Claude to copy from, so they aren't added.
    expect(alone).toContain("#c30");
    expect(alone).not.toContain("#0a7");

    // One without a macro, or with a mistake, is as its file has it.
    expect(withoutMacros(cwd, late)).toBe(late);
    const wrong = 'surface "s" title="Orders" {\n  order-row no="1042"\n  nonsense "y"\n}';
    expect(withoutMacros(cwd, wrong)).toBe(wrong);
  });

  it("copies it under another name, and leaves the first as it was", () => {
    const own = library({ "late-orders.kdl": late });
    expect(duplicateTemplate(own, "late-orders.kdl", "Late orders by week")).toBe("late-orders-by-week.kdl");
    expect(duplicateTemplate(own, "late-orders.kdl", "Late orders")).toBe("late-orders-2.kdl");
    expect(text(own, "late-orders-2.kdl")).toBe(late.replace("Late orders by week", "Late orders"));
    expect(text(own, "late-orders.kdl")).toBe(late);
  });

  it("moves it to the other shelf under a free name, and never onto a file or the kit's own", () => {
    const own = library({ "late-orders.kdl": late, "tokens.kdl": body });
    const cwd = project({ "late-orders.kdl": "theirs" });
    const kit = join(cwd, ".moonvane/surfaces");
    expect(moveTemplate(own, "late-orders.kdl", kit)).toBe("late-orders-2.kdl");
    expect(moveTemplate(own, "tokens.kdl", kit)).toBe("tokens-2.kdl");
    expect([text(kit, "late-orders.kdl"), text(kit, "late-orders-2.kdl")]).toEqual(["theirs", late]);
    expect(readdirSync(own)).toEqual([]);
    expect(moveTemplate(kit, "late-orders-2.kdl", join(own, "new"))).toBe("late-orders-2.kdl");
  });

  it("refuses a file that is gone meanwhile, or that is no template of the shelf, and changes nothing", () => {
    const own = library({ "late-orders.kdl": late, "notes.md": "Not a surface" });
    const gone = "There is no template `gone.kdl`";
    expect(() => renameTemplate(own, "gone.kdl", "Returns")).toThrow(gone);
    expect(() => describeTemplate(own, "gone.kdl", "Never")).toThrow(gone);
    expect(() => duplicateTemplate(own, "gone.kdl", "Returns")).toThrow(gone);
    expect(() => moveTemplate(own, "gone.kdl", own)).toThrow(gone);
    expect(() => moveTemplate(own, "notes.md", own)).toThrow("There is no template `notes.md`");
    expect(() => renameTemplate(own, "../late-orders.kdl", "Returns")).toThrow("There is no template");
    expect(readdirSync(own).sort()).toEqual(["late-orders.kdl", "notes.md"]);
  });
});

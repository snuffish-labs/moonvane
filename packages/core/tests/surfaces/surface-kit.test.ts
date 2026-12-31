import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { folderSettings } from "../../src/claude-code/folder-settings.js";
import { readSurfaceKit, saveTemplate } from "../../src/surfaces/kit.js";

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

describe("readSurfaceKit", () => {
  it("lists the tokens with their values and each template by its file and title, not its content", () => {
    const { prompt, problems } = readSurfaceKit(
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
    const { prompt, problems } = readSurfaceKit(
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
      readSurfaceKit(project({ "gate.kdl": text }))
        .prompt?.split("\n")
        .at(-1) ?? "";
    expect(line).toBe(`- \`.moonvane/surfaces/gate.kdl\`: "Gate", for "${"x".repeat(119)}…"`);
  });

  it("lists each macro by its name and params, and lets templates use them", () => {
    const macros = 'define "stat" params=["label", "value"] { card title=$param.label { text $param.value } }';
    const gate = 'surface "gate" title="Gate" { stat label="Open" value=1 }';
    const kit = readSurfaceKit(project({ "macros.kdl": macros, "gate.kdl": gate }));
    expect(kit.problems).toEqual([]);
    expect(kit.prompt).toContain("- `stat label= value=`");
    expect(kit.prompt).toContain('gate.kdl`: "Gate"');
    expect(kit.prompt).not.toContain("card title");
    expect([...kit.macros.keys()]).toEqual(["stat"]);
  });

  it("uses none of the macros when one is wrong, and says where", () => {
    const kit = readSurfaceKit(project({ "macros.kdl": 'define "ok" { text "x" }\ndefine "bad" { html "x" }' }));
    expect(kit).toEqual({
      macros: new Map(),
      prompt: null,
      problems: [".moonvane/surfaces/macros.kdl: 2:16 Unknown primitive 'html'"],
    });
  });

  it("says nothing for a folder without a kit", () => {
    const none = { macros: new Map(), prompt: null, problems: [] };
    expect(readSurfaceKit(project({}))).toEqual(none);
    expect(readSurfaceKit(join(tmpdir(), "kd-no-such-folder"))).toEqual(none);
  });

  it("leaves out a file it can't use, with its line, and keeps the others", () => {
    const { prompt, problems } = readSurfaceKit(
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
    const { prompt } = readSurfaceKit(project({ "tokens.kdl": `tokens { --shadow "${"0 1px 2px, ".repeat(20)}" }` }));
    expect(prompt).toContain("- `--shadow`: long, so read it in `.moonvane/surfaces/tokens.kdl`");
  });

  it("asks for quotes around a value the DSL reads as a call", () => {
    const { prompt, problems } = readSurfaceKit(project({ "tokens.kdl": "tokens {\n  --brand rgb(1, 2, 3)\n}" }));
    expect(prompt).toBeNull();
    expect(problems).toEqual([expect.stringMatching(/tokens\.kdl: 2:\d+ The value of --brand needs quotes/)]);
  });

  it("says when the folder can't be read, instead of stopping the session", () => {
    const cwd = mkdtempSync(join(tmpdir(), "kd-kit-"));
    dirs.push(cwd);
    mkdirSync(join(cwd, ".moonvane"));
    symlinkSync("surfaces", join(cwd, ".moonvane/surfaces"));
    const problem = expect.stringMatching(/^\.moonvane\/surfaces: ELOOP/);
    expect(readSurfaceKit(cwd)).toEqual({ macros: new Map(), prompt: null, problems: [problem] });
    expect(folderSettings(cwd)).toMatchObject({ files: [".moonvane/surfaces"], unreadable: [problem] });
  });

  it("takes only a tokens block in tokens.kdl", () => {
    const { prompt, problems } = readSurfaceKit(project({ "tokens.kdl": 'text "Hello"' }));
    expect(prompt).toBeNull();
    expect(problems).toEqual([expect.stringContaining("nothing else")]);
  });

  it("keeps the index short: at most 20 templates and 40 tokens, a long title cut, and how many more there are", () => {
    const files: Record<string, string> = {
      "tokens.kdl": `tokens {\n${Array.from({ length: 45 }, (_, i) => `  --t${i} "${i}px"`).join("\n")}\n}`,
    };
    for (let i = 10; i < 33; i++) files[`t${i}.kdl`] = `surface "t${i}" title="${"Long ".repeat(100)}" { text "Hi" }`;
    const { prompt } = readSurfaceKit(project(files));
    expect(prompt?.match(/surfaces\/t\d+\.kdl/g)).toHaveLength(20);
    expect(prompt?.match(/^- `--t/gm)).toHaveLength(40);
    expect(prompt).toContain("and 3 more");
    expect(prompt).toContain("and 5 more");
    expect(prompt?.length).toBeLessThan(6000);
  });
});

describe("saveTemplate", () => {
  const surface = (title: string) => `surface "s" title=${JSON.stringify(title)} { text "Hi" }`;

  it("saves a surface as a template the next session's prompt lists", () => {
    const cwd = mkdtempSync(join(tmpdir(), "kd-kit-"));
    dirs.push(cwd);
    const path = saveTemplate(cwd, surface("Välj en cache: Redis?"));
    expect(path).toBe(".moonvane/surfaces/valj-en-cache-redis.kdl");
    expect(readFileSync(join(cwd, path), "utf8")).toBe(surface("Välj en cache: Redis?"));
    expect(readSurfaceKit(cwd).prompt).toContain(`\`${path}\`: "Välj en cache: Redis?"`);
  });

  it("never writes over a file or takes the tokens' name", () => {
    const cwd = project({ "cache.kdl": "mine" });
    expect(saveTemplate(cwd, surface("Cache"))).toBe(".moonvane/surfaces/cache-2.kdl");
    expect(saveTemplate(cwd, surface("Cache"))).toBe(".moonvane/surfaces/cache-3.kdl");
    expect(saveTemplate(cwd, surface("Tokens"))).toBe(".moonvane/surfaces/tokens-2.kdl");
    expect(saveTemplate(cwd, surface("Macros"))).toBe(".moonvane/surfaces/macros-2.kdl");
    expect(saveTemplate(cwd, surface("../../日本"))).toBe(".moonvane/surfaces/surface.kdl");
    expect(readFileSync(join(cwd, ".moonvane/surfaces/cache.kdl"), "utf8")).toBe("mine");
  });

  it("refuses source with an error", () => {
    const cwd = project({});
    expect(() => saveTemplate(cwd, 'surface "s" { bogus "x" }')).toThrow(/1:\d+ Unknown primitive/);
    expect(() => saveTemplate(cwd, "")).toThrow();
  });
});

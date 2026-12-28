import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { definitionAskOf, findDefinitions } from "../../src/clones/definitions.js";
import { checkoutPull, type PullCheckout } from "../../src/clones/pull-clones.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

const pull = (head: string | null): PullCheckout => ({
  organization: "shop",
  project: "Payments",
  repository: "web shop",
  repositoryId: "r1",
  id: 7,
  source: "feature/pay",
  head,
});

/** MoonVane's clone of a teammate's repository with `files` on the pull request's branch; `dress` adds to it by hand. */
async function cloneOf(files: Record<string, string>, dress: (dir: string) => void = () => undefined) {
  const origin = mkdtempSync(join(tmpdir(), "kd-origin-"));
  git(origin, "init", "--quiet", "-b", "feature/pay");
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(origin, path)), { recursive: true });
    writeFileSync(join(origin, path), text);
  }
  dress(origin);
  git(origin, "add", ".");
  git(origin, "commit", "--quiet", "-m", "first");
  const root = mkdtempSync(join(tmpdir(), "kd-clones-"));
  const head = git(origin, "rev-parse", "HEAD");
  await checkoutPull(root, pull(head), "Bearer t", origin);
  const find = (name: string, path = "src/a.ts", signal = new AbortController().signal) =>
    findDefinitions(root, pull(head), { name, path }, signal);
  /** Each candidate as `path:line`. */
  const at = async (name: string, path?: string) => {
    const found = await find(name, path);
    return found.state === "found" ? found.files.flatMap((f) => f.at.map((n) => `${f.path}:${n}`)) : found.state;
  };
  return { root, head, origin, find, at };
}

afterEach(() => vi.unstubAllEnvs());

describe("finding where a name is declared in a pull request's clone", () => {
  it("finds C# declarations, not calls, comments or other languages' files", async () => {
    const { at, find } = await cloneOf({
      "src/IRetry.cs": "public interface IRetry\n{\n    Task RunAsync(int id);\n}\n",
      "src/Worker.cs": [
        "// RunAsync is called by the host",
        "public class Worker : IRetry",
        "{",
        "    public int Attempts { get; set; }",
        "    public async Task RunAsync(int id)",
        "    {",
        "        await RunAsync(id);",
        "        return Attempts;",
        "    }",
        "}",
        "",
      ].join("\n"),
      "src/Calls.cs": "if (ready) Save(x);\nitems.ForEach(x => Save(x));\n} else if (late) Save(\n",
      "src/Store.cs": "public (int, string) Save(Item x)\npublic List<int> Save(int x)\n",
      "src/run.ts": "export function RunAsync() {}\n",
    });
    expect(await at("Worker", "src/Program.cs")).toEqual(["src/Worker.cs:2"]);
    expect(await at("RunAsync", "src/Program.cs")).toEqual(["src/IRetry.cs:3", "src/Worker.cs:5"]);
    expect(await at("Save", "src/Program.cs")).toEqual(["src/Store.cs:1", "src/Store.cs:2"]);
    expect(await at("Attempts", "src/Program.cs")).toEqual(["src/Worker.cs:4"]);
    const found = await find("IRetry", "src/Program.cs");
    // The file comes whole, without the empty line after its last.
    expect(found).toEqual({
      state: "found",
      files: [
        { path: "src/IRetry.cs", at: [1], lines: ["public interface IRetry", "{", "    Task RunAsync(int id);", "}"] },
      ],
      more: false,
    });
  });

  it("finds TypeScript declarations in the languages that share names, the likeliest first", async () => {
    const { at } = await cloneOf({
      "src/a.ts": 'import { retry } from "./retry.js";\nretry(1);\nconst x = await retry(2);\n',
      "src/mock.ts": "export const fake = {\n  retry(n) {\n  },\n};\n",
      "src/retry.js": "export function retry(n) {\n  return n;\n}\n",
      "src/view.tsx": "export type Props = { retry: () => void };\nexport const retryAll = () => {};\n",
    });
    expect(await at("retry")).toEqual(["src/retry.js:1", "src/mock.ts:2"]);
    expect(await at("retryAll")).toEqual(["src/view.tsx:2"]);
    expect(await at("nowhere")).toEqual([]);
  });

  it("says so when the clone, or the pull request's commit in it, isn't there", async () => {
    const { root } = await cloneOf({ "src/a.ts": "class A {}\n" });
    const ask = { name: "A", path: "src/a.ts" };
    const { signal } = new AbortController();
    expect(await findDefinitions(root, pull("0".repeat(40)), ask, signal)).toEqual({ state: "no-clone" });
    expect(await findDefinitions(root, { ...pull(null), repositoryId: "r2" }, ask, signal)).toEqual({
      state: "no-clone",
    });
    // Azure DevOps sent no head: the branch's tip as last fetched.
    expect(await findDefinitions(root, pull(null), ask, signal)).toMatchObject({ files: [{ path: "src/a.ts" }] });
  });

  it("never follows a symlink out of the clone, and runs nothing of the branch", async () => {
    const outside = mkdtempSync(join(tmpdir(), "kd-outside-"));
    writeFileSync(join(outside, "secret.ts"), "export class Secret {}\n");
    const ran = join(outside, "ran");
    const { root, at } = await cloneOf(
      { "src/a.ts": "class A {}\n", "tool.sh": `#!/bin/sh\ntouch ${ran}\n` },
      (dir) => {
        symlinkSync(join(outside, "secret.ts"), join(dir, "src", "link.ts"));
        symlinkSync(outside, join(dir, "linked"));
        chmodSync(join(dir, "tool.sh"), 0o755);
        writeFileSync(join(dir, ".gitattributes"), "*.ts diff=evil filter=evil\n");
        writeFileSync(join(dir, ".gitconfig"), `[diff "evil"]\n  textconv = ./tool.sh\n`);
      },
    );
    // Even a clone whose own config names the branch's tool as a converter doesn't run it.
    git(join(root, "shop", "r1"), "config", "diff.evil.textconv", join(root, "shop", "r1-pr-7", "tool.sh"));
    expect(await at("Secret")).toEqual([]);
    expect(await at("A")).toEqual(["src/a.ts:1"]);
    expect(existsSync(ran)).toBe(false);
  });

  it("takes a name only as a name, and searches it as fixed text", async () => {
    for (const name of ["-O", "--open-files-in-pager=sh", "a.b", "a b", "$(id)", "", "1a", "a\nb", "x".repeat(300), 7])
      expect(() => definitionAskOf({ name, path: "a.ts" })).toThrow("Only a name in the code can be looked up");
    expect(() => definitionAskOf({ name: "a" })).toThrow("from the file it is in");
    expect(() => definitionAskOf(null)).toThrow();
    const { at } = await cloneOf({ "src/a.ts": "const $el = 1;\nconst el = 2;\nconst größe = 3;\n" });
    expect(await at("$el")).toEqual(["src/a.ts:1"]);
    expect(await at("el")).toEqual(["src/a.ts:2"]);
    expect(await at("größe")).toEqual(["src/a.ts:3"]);
    // A path that isn't one narrows nothing and names no file to git.
    expect(await at("el", "--no-index")).toEqual(["src/a.ts:2"]);
  });

  it("caps what it sends, and says there is more", async () => {
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`src/f${i}.ts`, "export class Many {}\n"]));
    const { find } = await cloneOf({
      ...many,
      "src/big.ts": `export class Big {}\n${`// ${"x".repeat(96)}\n`.repeat(12_000)}`,
      "src/long.ts": `${"a".repeat(600)}; class Long {}\n`,
      "src/again.ts": `${"Again, ".repeat(5)}class Again {}\nconst AgainAgainAgain = 1, x = 2; class Again {}\n`,
    });
    const found = await find("Many");
    expect(found).toMatchObject({ state: "found", more: true });
    expect(found.state === "found" && found.files).toHaveLength(12);
    // Only a line's first places are looked at, so a line made of one name can't hold main up; parts of words don't count.
    expect(await find("Again")).toMatchObject({ files: [{ path: "src/again.ts", at: [2] }] });
    // A file over the limit can't be shown, and a minified line isn't a declaration to read.
    expect(await find("Big")).toEqual({ state: "found", files: [], more: true });
    expect(await find("Long")).toEqual({ state: "found", files: [], more: false });
  });

  it("reads the answer whatever the user's own git config says", async () => {
    const { at } = await cloneOf({ "src/a.ts": "class A {}\n" });
    const config = join(mkdtempSync(join(tmpdir(), "kd-gitconfig-")), "config");
    writeFileSync(config, "[grep]\n\tcolumn = true\n\tfullName = false\n[color]\n\tui = always\n");
    vi.stubEnv("GIT_CONFIG_GLOBAL", config);
    expect(await at("A")).toEqual(["src/a.ts:1"]);
  });

  it("stops git when it is cancelled or late, and shows git's own error", async () => {
    const { find } = await cloneOf({ "src/a.ts": "class A {}\n" });
    const bin = mkdtempSync(join(tmpdir(), "kd-bin-"));
    const fake = (script: string) => {
      writeFileSync(join(bin, "git"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
    };
    fake("exec sleep 30");
    const search = new AbortController();
    const stopped = find("A", "src/a.ts", search.signal);
    search.abort();
    await expect(stopped).rejects.toThrow("Another search took this one's place");
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    const limit = vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(50));
    await expect(find("A")).rejects.toThrow("The search took longer than 10 seconds");
    limit.mockRestore();
    fake("echo 'fatal: bad object' >&2; exit 128");
    await expect(find("A")).rejects.toThrow("fatal: bad object");
  });
});

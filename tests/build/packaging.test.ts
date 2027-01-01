import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { parseSync } from "vite";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");

/** What a file still imports once it is built. `import { type A }` counts: verbatimModuleSyntax keeps its import. */
function runtimeImports(file: string): string[] {
  const code = readFileSync(file, "utf8");
  const { program, module, errors } = parseSync(file, code);
  expect(errors, file).toEqual([]);
  const from = program.body.flatMap((node) => {
    if (node.type === "ImportDeclaration") return node.importKind === "type" ? [] : [node.source.value];
    if (node.type === "ExportAllDeclaration" || node.type === "ExportNamedDeclaration")
      return node.exportKind === "type" || !node.source ? [] : [node.source.value];
    return [];
  });
  const lazy = module.dynamicImports.map(({ moduleRequest: { start, end } }) => code.slice(start + 1, end - 1));
  return [...from, ...lazy];
}

/** The workspace package entries main loads, from its own files and the ones in `src/shared` it uses. */
function loadedByMain(): string[] {
  const files = new Set([join(root, "src", "main", "main.ts")]);
  const entries = new Set<string>();
  // The loop also visits the files added while it runs.
  for (const file of files)
    for (const to of runtimeImports(file)) {
      if (to.startsWith(".")) files.add(resolve(file, "..", to.replace(/\.js$/, ".ts")));
      else if (to.startsWith("@moonvane/")) entries.add(to);
    }
  return [...entries].sort();
}

describe("packaging configuration and release gate", () => {
  it("uses the ASCII productName MoonVane with no separate display name, disables runAsNode, excludes sourcemaps, and stages core extraResources", () => {
    const builder = read("electron-builder.yml");
    expect(builder).toMatch(/^productName:\s+MoonVane$/m);
    expect(builder).toMatch(/^appId:\s+com\.snuffish\.moonvane$/m);
    expect(builder).not.toContain("CFBundleDisplayName");
    expect(builder).toMatch(/^\s+runAsNode:\s+false$/m);
    // The default AppImage runtime needs FUSE 2, which Ubuntu no longer brings.
    expect(builder).toMatch(/^toolsets:\n {2}appimage: "1\.0\.3"$/m);
    expect(builder).toContain("- dist/**");
    expect(builder).toContain('- "!dist/**/*.map"');
    expect(builder).toContain("from: core-deps/node_modules");
    expect(builder).toContain("to: core/node_modules");
    expect(builder).not.toMatch(/^\s+-\s+src\/\*\*$/m);
    expect(builder).toMatch(
      /-\s+from:\s+packages\/core\s*\n\s+to:\s+azure-devops\/node_modules\/@moonvane\/core\s*\n\s+filter:\s*\n\s+-\s+dist\/\*\*\s*\n\s+-\s+"!dist\/\*\*\/\*\.map"\s*\n\s+-\s+package\.json/m,
    );
  });

  it("builds and packages the answer panel's minimal preload (preload-panel.cjs) under dist/**", () => {
    const builder = read("electron-builder.yml");
    expect(builder).toMatch(/^files:\s*\n\s+-\s+dist\/\*\*/m);
    const tsconfig = JSON.parse(read("tsconfig.build.json")) as {
      include?: string[];
      compilerOptions?: { outDir?: string };
    };
    expect(tsconfig.include).toContain("src/**/*.cts");
    expect(tsconfig.compilerOptions?.outDir).toBe("dist");
    const main = read("src/main/main.ts");
    expect(main).toContain('join(root, "dist", "preload", "preload-panel.cjs")');
    expect(existsSync(join(root, "src", "preload", "preload-panel.cts"))).toBe(true);
  });

  it("cleans dist before building, builds MoonVane and core-deps before electron-builder, and keeps renderer-only deps out of dependencies", () => {
    const pkg = JSON.parse(read("package.json")) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    const build = pkg.scripts?.build ?? "";
    expect(build).toMatch(/rmSync\(['"]dist['"]/);
    const script = pkg.scripts?.package ?? "";
    const parts = script.split("&&").map((part) => part.trim());
    expect(parts).toEqual([
      "npm run build",
      "npm run core:deps",
      "node scripts/app-control.mjs",
      // The commit is what the packaged app compares a newer build with (src/main/updates/newer-build.ts).
      "electron-builder -c.extraMetadata.commit=$(git rev-parse HEAD)",
    ]);
    expect(Object.keys(pkg.dependencies ?? {}).sort()).toEqual([
      "@moonvane/azure-devops",
      "@moonvane/core",
      "@moonvane/dsl",
      "@moonvane/github",
      "@moonvane/pulls",
      "node-pty",
    ]);
  });

  it("runs package.yml checks from an isolated copy outside the repo without ELECTRON_RUN_AS_NODE, boots the GUI, and widens PR triggers", () => {
    const workflow = read(".github", "workflows", "package.yml");
    // runAsNode: false disables ELECTRON_RUN_AS_NODE on the packaged binary.
    expect(workflow).not.toContain("ELECTRON_RUN_AS_NODE");
    // macOS bundle uses ASCII MoonVane.app (issue 566).
    expect(workflow).toContain("release/mac-arm64/MoonVane.app/Contents/MacOS/MoonVane");
    expect(workflow).toContain("release/mac-arm64/MoonVane.app/Contents/Resources");
    // Copies packaged output outside the repo once and runs all probes against the isolated copy.
    expect(workflow).toContain("ISOLATED_EXE");
    expect(workflow).toContain("ISOLATED_RES");
    expect(workflow).toContain('npx asar extract "$ISOLATED_RES/app.asar"');
    expect(workflow).toContain('node "$ISOLATED_RES/core/node_modules/@moonvane/core/dist/session/session-host.js"');
    expect(workflow).toContain('node "$ISOLATED_RES/azure-devops/dist/sync.js"');
    expect(workflow).toContain('node "$ISOLATED_RES/core/node_modules/@moonvane/core/dist/read-only-host.js"');
    // Boots the packaged GUI from the isolated copy with a fresh profile and keeps macOS crash report collection.
    expect(workflow).toContain('run=("$ISOLATED_EXE")');
    expect(workflow).toContain('--user-data-dir="$profile" --dir "$project" > "$profile/out"');
    // On Linux the file you download, with the sandbox as it comes: not the unpacked app.
    expect(workflow).toContain("run=(xvfb-run -a release/*.AppImage)");
    expect(workflow).not.toContain("--no-sandbox");
    expect(workflow).toContain("DiagnosticReports");
    // Widened PR trigger paths cover workspace sources, session/plan modules, and icons.
    for (const trigger of [
      "packages/core/src/**",
      "packages/dsl/src/**",
      "src/main/sessions/session*.ts",
      "src/main/plans/plans.ts",
      "assets/icons/**",
    ]) {
      expect(workflow).toContain(`- ${trigger}`);
    }
  });

  it("checks that every workspace package entry main loads, itself or through src/shared, loads from the packaged app", () => {
    const names = /const names = \[([^\]]*)\]/.exec(read(".github", "workflows", "package.yml"))?.[1] ?? "";
    const checked = [...names.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const loaded = loadedByMain();
    // One that main imports itself, and one that only src/shared does.
    expect(loaded).toEqual(expect.arrayContaining(["@moonvane/core/history", "@moonvane/core/asked-lines"]));
    expect(loaded.filter((name) => !checked.includes(name))).toEqual([]);
  });

  it("packs every menu bar icon main loads, and looks for each in the packaged app", () => {
    const loaded = [...read("src", "main", "windows", "main-windows.ts").matchAll(/"(tray\w+)\.png"/g)].map(
      (m) => m[1],
    );
    expect(loaded).toHaveLength(4);
    expect(read("electron-builder.yml")).toMatch(/^ {2}- assets\/icons\/tray\*\.png$/m);
    const workflow = read(".github", "workflows", "package.yml");
    for (const name of loaded) expect(workflow).toContain(` ${name}.png `);
  });

  it("packages again when a job never got a runner, and not when one broke", () => {
    const workflow = read(".github", "workflows", "package-again.yml");
    const script = /^ {8}run: \|\n((?: {10}.*\n?)+)/m.exec(workflow)?.[1] ?? "";
    const bin = mkdtempSync(join(tmpdir(), "moonvane-gh-"));
    try {
      // GitHub's side: the run's jobs, and a note of what it is asked to run again.
      writeFileSync(
        join(bin, "gh"),
        '#!/bin/sh\nif [ "$2" = -X ]; then echo "again: $4"; else printf %s "$JOBS"; fi\n',
        { mode: 0o755 },
      );
      const packagedAgain = (...jobs: { conclusion: string; steps: object[] }[]) => {
        const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, RUN: "runs/1" };
        const out = spawnSync("bash", ["-e", "-c", script], {
          encoding: "utf8",
          env: { ...env, JOBS: JSON.stringify({ jobs }) },
        });
        expect(out.status, out.stderr).toBe(0);
        return out.stdout.includes("again: runs/1/rerun-failed-jobs");
      };
      const passed = { conclusion: "success", steps: [{}] };
      const noRunner = { conclusion: "cancelled", steps: [] };
      expect(packagedAgain(passed, noRunner)).toBe(true);
      expect(packagedAgain(passed, { conclusion: "failure", steps: [{}] })).toBe(false);
      expect(packagedAgain({ conclusion: "failure", steps: [{}] }, noRunner)).toBe(false);
      expect(packagedAgain(passed, { conclusion: "cancelled", steps: [{}] })).toBe(false);
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it("lets only the job that publishes a release write to the repository, and runs none of our code there", () => {
    const [before = "", publish = ""] = read(".github", "workflows", "release.yml").split("\n  publish:\n");
    expect(before).not.toContain(": write");
    expect(publish).toContain("contents: write");
    expect(publish).not.toMatch(/checkout|npm|node /);
    expect(publish).toContain("if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'");
  });

  it("loads azure-devops/dist/sync.js from an isolated temp directory when the packages it imports are staged as configured", () => {
    const syncDist = join(root, "packages", "azure-devops", "dist", "sync.js");
    const coreDist = join(root, "packages", "core", "dist", "json-file.js");
    if (!existsSync(coreDist)) {
      execFileSync("npm", ["run", "core:build"], { cwd: root, stdio: "pipe" });
    }
    if (!existsSync(syncDist)) {
      execFileSync("npm", ["run", "build", "-w", "@moonvane/pulls"], { cwd: root, stdio: "pipe" });
      execFileSync("npm", ["run", "build", "-w", "@moonvane/azure-devops"], { cwd: root, stdio: "pipe" });
    }

    const stage = mkdtempSync(join(tmpdir(), "kladler-sync-stage-"));
    try {
      const azureDir = join(stage, "azure-devops");
      mkdirSync(azureDir, { recursive: true });
      cpSync(join(root, "packages", "azure-devops", "dist"), join(azureDir, "dist"), { recursive: true });
      cpSync(join(root, "packages", "azure-devops", "package.json"), join(azureDir, "package.json"));

      // Without the staged packages, running outside the repo fails with ERR_MODULE_NOT_FOUND.
      const missingCore = spawnSync(process.execPath, [join(azureDir, "dist", "sync.js")], {
        cwd: stage,
        encoding: "utf8",
      });
      expect(missingCore.status).not.toBe(0);
      expect(missingCore.stderr).toContain("ERR_MODULE_NOT_FOUND");

      // Mirroring electron-builder.yml's extraResources lets sync.js load the packages it imports cleanly.
      const yml = read("electron-builder.yml");
      for (const name of ["core", "pulls"]) {
        expect(yml).toContain(`to: azure-devops/node_modules/@moonvane/${name}`);
        const dir = join(azureDir, "node_modules", "@moonvane", name);
        mkdirSync(dir, { recursive: true });
        cpSync(join(root, "packages", name, "dist"), join(dir, "dist"), { recursive: true });
        cpSync(join(root, "packages", name, "package.json"), join(dir, "package.json"));
      }

      const staged = spawnSync(process.execPath, [join(azureDir, "dist", "sync.js")], {
        cwd: stage,
        encoding: "utf8",
      });
      expect(staged.status).not.toBe(0);
      expect(staged.stderr).toContain("runs only as MoonVane's utilityProcess");
      expect(staged.stderr).not.toContain("ERR_MODULE_NOT_FOUND");
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  });

  it("packages the Linux server via Docker on non-Linux hosts without touching host node_modules", () => {
    const stage = mkdtempSync(join(tmpdir(), "moonvane-server-pkg-"));
    const bin = mkdtempSync(join(tmpdir(), "moonvane-docker-bin-"));
    try {
      mkdirSync(join(stage, "bin"), { recursive: true });
      mkdirSync(join(stage, "dist", "renderer", "assets"), { recursive: true });
      writeFileSync(
        join(stage, "package.json"),
        JSON.stringify({ name: "moonvane", version: "0.1.0", type: "module" }),
      );
      writeFileSync(join(stage, "bin", "moonvane.mjs"), 'export const ok = "moonvane";\n');
      writeFileSync(join(stage, "dist", "renderer", "phone.html"), '<script src="./assets/phone.js"></script>\n');
      writeFileSync(join(stage, "dist", "renderer", "phone.webmanifest"), "{}");
      writeFileSync(join(stage, "dist", "renderer", "phone-icon.png"), "png");
      writeFileSync(join(stage, "dist", "renderer", "phone-push.js"), "");
      writeFileSync(join(stage, "dist", "renderer", "assets", "phone.js"), "console.log('phone');\n");
      // Fake docker records the exact arguments and verifies host-staged outputs exist before the container runs.
      writeFileSync(join(bin, "docker"), '#!/bin/sh\nfor arg in "$@"; do printf "%s\\n" "$arg"; done\n', {
        mode: 0o755,
      });

      const scriptUrl = new URL(`file://${join(root, "scripts", "server-package.mjs")}`).href;
      const viteUrl = new URL(`file://${join(root, "node_modules", "vite", "dist", "node", "index.js")}`).href;
      const runAsDarwin = (pathEnv: string, extraArgs: string[] = []) =>
        spawnSync(
          process.execPath,
          [
            "--input-type=module",
            "-e",
            `await import(${JSON.stringify(viteUrl)}); Object.defineProperty(process, "platform", { value: "darwin" }); await import(${JSON.stringify(scriptUrl)});`,
            "--",
            ...extraArgs,
          ],
          {
            cwd: stage,
            encoding: "utf8",
            env: { ...process.env, PATH: pathEnv, VERSION: "1.2.3" },
          },
        );

      const ok = runAsDarwin(`${bin}${delimiter}${process.env.PATH}`);
      expect(ok.status, ok.stderr).toBe(0);
      expect(ok.stdout.trim().split("\n")).toEqual([
        "run",
        "--rm",
        "--platform",
        "linux/amd64",
        "-v",
        `${stage}:/work`,
        "-w",
        "/work",
        "-e",
        "VERSION=1.2.3",
        "node:22-bookworm",
        "node",
        "scripts/server-package.mjs",
        "--finish",
      ]);
      expect(existsSync(join(stage, "release", "moonvane-server", "dist", "moonvane.js"))).toBe(true);
      expect(existsSync(join(stage, "release", "moonvane-server", "dist", "renderer", "assets", "phone.js"))).toBe(
        true,
      );

      const noDocker = runAsDarwin("/nonexistent");
      expect(noDocker.status).not.toBe(0);
      expect(noDocker.stderr).toContain("Docker is needed");

      const finishOnDarwin = runAsDarwin(`${bin}${delimiter}${process.env.PATH}`, ["--finish"]);
      expect(finishOnDarwin.status).not.toBe(0);
      expect(finishOnDarwin.stderr).toContain("can only be finished on Linux");
    } finally {
      rmSync(stage, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  });
});

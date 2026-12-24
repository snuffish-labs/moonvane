import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CloudSession,
  CloudSessions,
  cloudBranch,
  cloudSessionLink,
} from "../../../src/main/cloud/cloud-sessions.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-cloud-sessions-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const TASK = "Add a CSV export to the report list.\nFollow the PDF export and add tests.";

function store(file = join(dir, "cloud-sessions.json")) {
  let n = 0;
  const onChange = vi.fn<(sessions: CloudSession[]) => void>();
  const sessions = new CloudSessions({ file, newId: () => `cloud-${++n}`, now: () => 1_000 + n, onChange });
  return { sessions, onChange, file };
}

describe("a cloud session's branch", () => {
  it("makes a branch under claude/ from the task's first words, which no other row has", () => {
    expect(cloudBranch(TASK, [])).toBe("claude/add-a-csv-export-to");
    expect(cloudBranch(TASK, ["claude/add-a-csv-export-to", "claude/add-a-csv-export-to-2"])).toBe(
      "claude/add-a-csv-export-to-3",
    );
    expect(cloudBranch("Översätt felmeddelandena: `E_AUTH`, 2 st!", [])).toBe(
      "claude/oversatt-felmeddelandena-e-auth-2",
    );
    expect(cloudBranch("internationalization ".repeat(4), [])).toBe("claude/internationalization-internationalizatio");
    expect(cloudBranch("修复登录", [])).toBe("claude/task");
  });
});

describe("the saved cloud sessions", () => {
  it("saves a row with its branch before it answers, newest first, and brings them back at the next launch", async () => {
    const first = store();
    const start = { repository: "acme/shop-web", folder: "/work/shop-web", from: "main" };
    const one = await first.sessions.add(start, ` ${TASK} `, []);
    expect(one).toEqual({
      ...{ id: "cloud-1", name: "Add a CSV export to the report list.", task: TASK },
      ...{ ...start, branch: "claude/add-a-csv-export-to", openedAt: 1_001 },
    });
    // A long first line is cut to a title's length.
    const long = await first.sessions.add(
      { repository: "acme/docs", folder: "/work/docs", from: null },
      "word ".repeat(30),
      [],
    );
    expect(long.name).toBe(`${"word ".repeat(13)}word…`);
    await first.sessions.remove(long.id);
    // In the file by the time the caller opens the browser.
    expect(JSON.parse(readFileSync(first.file, "utf8"))).toEqual({ sessions: [one] });
    const [two, other] = await Promise.all([
      first.sessions.add(start, TASK, []),
      first.sessions.add({ repository: "acme/shop-api", folder: "/work/shop-api", from: null }, TASK, []),
    ]);
    expect([two.branch, other.branch]).toEqual(["claude/add-a-csv-export-to-2", "claude/add-a-csv-export-to"]);
    expect(first.onChange).toHaveBeenLastCalledWith([other, two, one]);

    const next = store();
    await next.sessions.read();
    expect(next.sessions.list()).toEqual([other, two, one]);
    expect(next.onChange).toHaveBeenCalledExactlyOnceWith([other, two, one]);
  });

  it("removes a row, and says when there is none to remove", async () => {
    const { sessions, file } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    await sessions.remove(one.id);
    expect(sessions.list()).toEqual([]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ sessions: [] });
    await expect(sessions.remove(one.id)).rejects.toThrow("No cloud session cloud-1");
    expect(() => sessions.get("cloud-9")).toThrow("No cloud session cloud-9");
  });

  it("shows no row that couldn't be saved", async () => {
    const { sessions, onChange } = store(join(dir, "missing", "cloud-sessions.json"));
    await expect(
      sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []),
    ).rejects.toThrow(/ENOENT/);
    expect(sessions.list()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("starts with no rows without a file, and refuses a file that isn't its own", async () => {
    const { sessions, file } = store();
    await sessions.read();
    expect(sessions.list()).toEqual([]);
    writeFileSync(file, JSON.stringify({ sessions: [{ id: "cloud-1", task: TASK }] }));
    await expect(sessions.read()).rejects.toThrow(
      "A cloud session needs an id, a name, a task, a repository, a folder",
    );
    writeFileSync(file, "[]");
    await expect(sessions.read()).rejects.toThrow(`${file}: expected { "sessions": [...] }`);
  });

  it("gives out no branch that is on GitHub already, as a removed row's can be", async () => {
    const { sessions } = store();
    const start = { repository: "acme/shop-web", folder: "/work/shop-web", from: "main" };
    const pushed = ["claude/add-a-csv-export-to", "claude/eslint-10"];
    expect((await sessions.add(start, TASK, pushed)).branch).toBe("claude/add-a-csv-export-to-2");
  });

  it("saves nothing over rows it couldn't read", async () => {
    const { sessions, file } = store();
    const kept = JSON.stringify({ sessions: [{ id: "cloud-1", task: TASK }] });
    writeFileSync(file, kept);
    await expect(sessions.read()).rejects.toThrow("A cloud session needs an id");
    await expect(
      sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []),
    ).rejects.toThrow(
      "The saved cloud sessions couldn't be read, so nothing is saved over them: A cloud session needs",
    );
    expect(readFileSync(file, "utf8")).toBe(kept);
  });
});

describe("the link of a saved cloud session", () => {
  it("carries the task, then the brief with its branch and its pull request's title", async () => {
    const { sessions } = store();
    const one = await sessions.add({ repository: "acme/shop-web", folder: "/work/shop-web", from: "main" }, TASK, []);
    const link = new URL(cloudSessionLink(one));
    expect(link.searchParams.get("repositories")).toBe("acme/shop-web");
    const prompt = link.searchParams.get("prompt") ?? "";
    expect(prompt.startsWith(`${TASK}\n\nHow to report.`)).toBe(true);
    expect(prompt).toContain("1. Work on the branch claude/add-a-csv-export-to. Push your first commit to it early.");
    expect(prompt).toContain(
      'open a draft pull request from that branch, titled "Add a CSV export to the report list."',
    );
    expect(prompt).toContain('Start the comment with the line "MoonVane: asks you"');
    expect(prompt).toContain('Start the comment with the line "MoonVane: done"');
  });
});

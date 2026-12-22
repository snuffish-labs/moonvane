import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openLog } from "../../../src/main/app/log.js";
import {
  DISABLE_FEEDBACK_ISSUE_ENV,
  fileIssue,
  ghToken,
  sendFeedback,
} from "../../../src/main/feedback/feedback-issue.js";

type Seen = { method: string; path: string; auth: string; body: Record<string, unknown> | null };

/** A stand-in for GitHub's REST API: answers each `METHOD path` from `routes`, 404 for the rest, and records calls. */
async function fakeGitHub(routes: Record<string, unknown>) {
  const seen: Seen[] = [];
  const read = (req: IncomingMessage) =>
    new Promise<string>((resolve) => {
      let text = "";
      req.on("data", (c) => (text += c));
      req.on("end", () => resolve(text));
    });
  const server = createServer(async (req, res) => {
    const text = await read(req);
    const key = `${req.method} ${req.url}`;
    seen.push({
      method: req.method ?? "",
      path: req.url ?? "",
      auth: req.headers.authorization ?? "",
      body: text ? JSON.parse(text) : null,
    });
    const found = key in routes;
    res.writeHead(found ? 200 : 404, { "content-type": "application/json" });
    res.end(JSON.stringify(found ? routes[key] : { message: "Not Found" }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  servers.push(server);
  return { api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}
const servers: ReturnType<typeof createServer>[] = [];
const originalDisable = process.env[DISABLE_FEEDBACK_ISSUE_ENV];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
  if (originalDisable === undefined) delete process.env[DISABLE_FEEDBACK_ISSUE_ENV];
  else process.env[DISABLE_FEEDBACK_ISSUE_ENV] = originalDisable;
});

const parts = {
  folder: "2026-12-16-14-26-01",
  title: "The count is off by one",
  markdown: "# Feedback\n\n1. Pin at 10, 20: here",
  context: "Sessions:\n  none",
  png: Buffer.from("png bytes"),
  more: [],
};
const R = "/repos/snuffish-labs/moonvane";
const issue = { number: 12, html_url: "https://github.com/snuffish-labs/moonvane/issues/12" };

describe("fileIssue", () => {
  it("makes the feedback branch from the default branch, stores the screenshot there and files a labelled issue", async () => {
    const { api, seen } = await fakeGitHub({
      [`GET ${R}`]: { default_branch: "main" },
      [`GET ${R}/git/ref/heads/main`]: { object: { sha: "abc123" } },
      [`POST ${R}/git/refs`]: {},
      [`PUT ${R}/contents/feedback/2026-12-16-14-26-01/screenshot.png`]: {},
      [`POST ${R}/issues`]: issue,
    });
    expect(await fileIssue(api, "snuffish-labs/moonvane", "tok", parts)).toEqual({ number: 12, url: issue.html_url });
    expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual([
      `GET ${R}/git/ref/heads/feedback`,
      `GET ${R}`,
      `GET ${R}/git/ref/heads/main`,
      `POST ${R}/git/refs`,
      `PUT ${R}/contents/feedback/2026-12-16-14-26-01/screenshot.png`,
      `POST ${R}/issues`,
    ]);
    expect(seen.every((s) => s.auth === "Bearer tok")).toBe(true);
    expect(seen[3]?.body).toEqual({ ref: "refs/heads/feedback", sha: "abc123" });
    expect(seen[4]?.body).toMatchObject({ branch: "feedback", content: Buffer.from("png bytes").toString("base64") });
    const filed = seen[5]?.body;
    expect(filed?.title).toBe("The count is off by one");
    expect(filed?.labels).toEqual(["feedback"]);
    expect(filed?.body).toBe(
      [
        "![The window with the marks](https://github.com/snuffish-labs/moonvane/blob/feedback/feedback/2026-12-16-14-26-01/screenshot.png?raw=true)",
        "",
        "# Feedback\n\n1. Pin at 10, 20: here",
        "<details><summary>context.txt</summary>",
        "",
        "```",
        "Sessions:\n  none",
        "```",
        "</details>",
      ].join("\n"),
    );
  });

  it("stores each other screenshot beside the first and shows them all in the issue", async () => {
    const dir = `${R}/contents/feedback/2026-12-16-14-26-01`;
    const { api, seen } = await fakeGitHub({
      [`GET ${R}/git/ref/heads/feedback`]: { object: { sha: "f00" } },
      [`PUT ${dir}/screenshot.png`]: {},
      [`PUT ${dir}/screenshot-2.png`]: {},
      [`PUT ${dir}/screenshot-3.png`]: {},
      [`POST ${R}/issues`]: issue,
    });
    const more = [Buffer.from("second"), Buffer.from("third")];
    await fileIssue(api, "snuffish-labs/moonvane", "tok", { ...parts, context: "", more });
    expect(seen.map((s) => `${s.method} ${s.path}`)).toEqual([
      `GET ${R}/git/ref/heads/feedback`,
      `PUT ${dir}/screenshot.png`,
      `PUT ${dir}/screenshot-2.png`,
      `PUT ${dir}/screenshot-3.png`,
      `POST ${R}/issues`,
    ]);
    expect(seen[3]?.body).toMatchObject({ content: Buffer.from("third").toString("base64") });
    const raw = "https://github.com/snuffish-labs/moonvane/blob/feedback/feedback/2026-12-16-14-26-01";
    expect(String(seen[4]?.body?.body).split("\n\n")[0]).toBe(
      [
        `![The window with the marks](${raw}/screenshot.png?raw=true)`,
        `![Screenshot 2](${raw}/screenshot-2.png?raw=true)`,
        `![Screenshot 3](${raw}/screenshot-3.png?raw=true)`,
      ].join("\n"),
    );
  });

  it("uses the feedback branch when it is there, and says what GitHub refused", async () => {
    const { api, seen } = await fakeGitHub({ [`GET ${R}/git/ref/heads/feedback`]: { object: { sha: "f00" } } });
    await expect(fileIssue(api, "snuffish-labs/moonvane", "tok", { ...parts, context: "" })).rejects.toThrow(
      `GitHub said 404 to PUT /contents/feedback/2026-12-16-14-26-01/screenshot.png`,
    );
    expect(seen.map((s) => s.method)).toEqual(["GET", "PUT"]);
  });

  it("refuses to call the GitHub API when MOONVANE_DISABLE_FEEDBACK_ISSUE is set", async () => {
    process.env[DISABLE_FEEDBACK_ISSUE_ENV] = "1";
    const { api, seen } = await fakeGitHub({ [`POST ${R}/issues`]: issue });
    await expect(fileIssue(api, "snuffish-labs/moonvane", "tok", parts)).rejects.toThrow(
      `Filing feedback issues is disabled (${DISABLE_FEEDBACK_ISSUE_ENV}).`,
    );
    expect(seen).toEqual([]);
  });
});

describe("ghToken", () => {
  it("asks the GitHub CLI for its token, trying Homebrew's folders when gh isn't on PATH", async () => {
    const tried: string[] = [];
    const token = await ghToken(async (file) => {
      tried.push(file);
      if (file === "gh") throw Object.assign(new Error("not found"), { code: "ENOENT" });
      return "gho_token\n";
    });
    expect(token).toBe("gho_token");
    expect(tried).toEqual(["gh", "/opt/homebrew/bin/gh"]);
  });

  it("says to sign in when gh has no sign-in, and to install it when there is no gh", async () => {
    const signedOut = async () => {
      throw Object.assign(new Error("exit 1"), { code: 1, stderr: "no oauth token found for github.com" });
    };
    await expect(ghToken(signedOut)).rejects.toThrow("Run gh auth login, then send again. no oauth token found");
    const missing = async () => {
      throw Object.assign(new Error("not found"), { code: "ENOENT" });
    };
    await expect(ghToken(missing)).rejects.toThrow("can't find the GitHub CLI (gh)");
  });

  it("refuses to invoke gh when MOONVANE_DISABLE_FEEDBACK_ISSUE is set", async () => {
    process.env[DISABLE_FEEDBACK_ISSUE_ENV] = "1";
    const runGh = vi.fn(async () => "gho_should_not_be_read");
    await expect(ghToken(runGh)).rejects.toThrow(`Filing feedback issues is disabled (${DISABLE_FEEDBACK_ISSUE_ENV}).`);
    expect(runGh).not.toHaveBeenCalled();
  });
});

describe("sendFeedback", () => {
  const PNG = `data:image/png;base64,${Buffer.from("png bytes").toString("base64")}`;
  const report = {
    summary: "The count is off by one",
    view: "Home",
    marks: [],
    marked: PNG,
    original: null,
    more: [],
    version: true,
    logs: false,
  };
  const setup = (file: () => Promise<{ number: number; url: string }>) => {
    const home = mkdtempSync(join(tmpdir(), "kladler-send-"));
    const dir = join(home, "feedback");
    const log = openLog(join(home, "logs"), "main", 100_000);
    return {
      dir,
      log,
      deps: { dir, home, version: async () => "MoonVane 1.0", diagnostics: async () => "", file, log },
    };
  };

  it("saves the report in its own folder, then files it, and answers with both", async () => {
    const { dir, deps } = setup(async () => ({ number: 7, url: "https://github.com/o/r/issues/7" }));
    const sent = await sendFeedback(report, deps);
    const [folder] = readdirSync(dir);
    expect(sent).toEqual({
      folder: `~/feedback/${folder}`,
      issue: { number: 7, url: "https://github.com/o/r/issues/7" },
    });
    expect(readFileSync(join(dir, folder ?? "", "feedback.md"), "utf8")).toContain("MoonVane 1.0");
  });

  it("keeps the saved folder when filing fails, and says why with the error id", async () => {
    const { log, deps } = setup(async () => {
      throw new Error("gh is not signed in");
    });
    const sent = await sendFeedback(report, deps);
    const id = /\[([0-9a-f]{6})\] filing feedback as an issue/.exec(readFileSync(log.path, "utf8"))?.[1];
    expect(sent.issue).toEqual({ error: `gh is not signed in (error id ${id})` });
  });

  it("saves the folder without calling file() when MOONVANE_DISABLE_FEEDBACK_ISSUE is set", async () => {
    process.env[DISABLE_FEEDBACK_ISSUE_ENV] = "1";
    const file = vi.fn(async () => ({ number: 99, url: "https://github.com/o/r/issues/99" }));
    const { dir, deps } = setup(file);
    const sent = await sendFeedback(report, deps);
    expect(file).not.toHaveBeenCalled();
    expect(readdirSync(dir)).toHaveLength(1);
    expect(sent.issue).toEqual({
      error: expect.stringMatching(
        /^Filing feedback issues is disabled \(MOONVANE_DISABLE_FEEDBACK_ISSUE\)\. \(error id [0-9a-f]{6}\)$/,
      ),
    });
  });
});

import { describe, expect, it } from "vitest";
import { cliToken, whoAmI } from "../src/account.js";

const missing = () => Promise.reject(Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" }));

describe("the GitHub CLI's sign-in", () => {
  it("is github.com's, also when the app has no shell PATH to find gh in", async () => {
    const asked: string[][] = [];
    const token = await cliToken((file, args) => {
      asked.push(args);
      return file === "/opt/homebrew/bin/gh" ? Promise.resolve("made-up\n") : missing();
    });
    expect(token).toBe("made-up");
    expect(asked.at(-1)).toEqual(["auth", "token", "--hostname", "github.com"]);
  });

  it("says what to install when there is no gh, and what to run when it isn't signed in", async () => {
    await expect(cliToken(missing)).rejects.toThrow("can't find the GitHub CLI (gh). Install it and run gh auth login");
    const signedOut = () => Promise.reject(Object.assign(new Error("exit 1"), { stderr: "no oauth token found\n" }));
    await expect(cliToken(signedOut)).rejects.toThrow("Run gh auth login, then try again. no oauth token found");
    await expect(cliToken(async () => "\n")).rejects.toThrow("Run gh auth login");
  });
});

describe("who the sign-in is", () => {
  const answering = (body: unknown, status = 200) => (async () => Response.json(body, { status })) as typeof fetch;

  it("is their name, or their login when they never wrote one", async () => {
    expect(await whoAmI("t", answering({ id: 7, login: "sam-l", name: "Sam Lind" }))).toEqual({
      id: 7,
      login: "sam-l",
      name: "Sam Lind",
    });
    expect((await whoAmI("t", answering({ id: 7, login: "sam-l", name: null }))).name).toBe("sam-l");
  });

  it("says why there is none", async () => {
    await expect(whoAmI("t", answering({}, 401))).rejects.toThrow("GitHub refused the sign-in. Run gh auth login");
    await expect(whoAmI("t", answering({}, 502))).rejects.toThrow("GitHub answered 502");
    await expect(whoAmI("t", answering([]))).rejects.toThrow("didn't say who");
  });

  it("needs the rights to read private repositories and your teams", async () => {
    const having = (rights: string) =>
      (async () => Response.json({ id: 7, login: "sam-l" }, { headers: { "x-oauth-scopes": rights } })) as typeof fetch;
    expect((await whoAmI("t", having("gist, admin:org, repo"))).login).toBe("sam-l");
    await expect(whoAmI("t", having("gist"))).rejects.toThrow("Run gh auth refresh -s repo,read:org, then try again");
    await expect(whoAmI("t", having("repo"))).rejects.toThrow("gh auth refresh -s read:org,");
  });
});

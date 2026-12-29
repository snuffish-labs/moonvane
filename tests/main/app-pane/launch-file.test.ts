import { describe, expect, it } from "vitest";
import { launchServers } from "../../../src/main/app-pane/launch-file.js";

const read = (configurations: unknown[]) => launchServers(JSON.stringify({ configurations }), "/work/shop");
const npm = { name: "web", runtimeExecutable: "npm", runtimeArgs: ["run", "dev"] };

describe("launchServers", () => {
  it("reads a file with comments and trailing commas, and keeps the // of an address", () => {
    const text = `{
      // The servers
      "version": "0.0.1",
      "configurations": [
        { "name": "web", /* npm */ "runtimeExecutable": "npm", "runtimeArgs": ["run", "dev"], "port": 5173, },
        { "name": "mine", "url": "https://app.localhost:8443" }, // you start it
      ],
    }`;
    expect(launchServers(text, "/work/shop")).toEqual([
      {
        name: "web",
        origin: "http://localhost:5173",
        port: 5173,
        run: { file: "npm", args: ["run", "dev"], cwd: "/work/shop", env: {}, autoPort: undefined },
      },
      { name: "mine", origin: "https://app.localhost:8443", port: 8443, run: null },
    ]);
  });

  it("runs a program with node, in a folder of the project", () => {
    const cwd = "$" + "{workspaceFolder}/api";
    const [server] = read([{ name: "api", program: "server.js", args: ["-v"], cwd, env: { A: "1" }, autoPort: false }]);
    expect(server).toMatchObject({
      port: 3000,
      run: { file: "node", args: ["server.js", "-v"], cwd: "/work/shop/api", env: { A: "1" }, autoPort: false },
    });
  });

  it.each([
    ["another computer's address", { name: "web", url: "https://example.com" }, "on this computer"],
    ["a name that only looks local", { name: "web", url: "http://localhost.example.com" }, "on this computer"],
    [
      "an address with a path",
      { ...npm, url: "http://localhost:3000/admin" },
      "end after the port: http://localhost:3000",
    ],
    ["a password in the address", { name: "web", url: "http://me:x@localhost:3000" }, "end after the port"],
    ["two ports", { ...npm, port: 3000, url: "http://localhost:4000" }, "two ports, 4000 and 3000"],
    ["a folder outside the project", { ...npm, cwd: "../other" }, "folder in the project"],
    ["nothing to run or open", { name: "web" }, "It needs a"],
    ["arguments that aren't a list", { ...npm, runtimeArgs: "run dev" }, "a list of texts"],
    ["a port that is no port", { ...npm, port: 70_000 }, "a port number"],
  ])("refuses %s, and names the server", (_what, entry, why) => {
    expect(() => read([entry])).toThrow(why);
    expect(() => read([entry])).toThrow(/^web: /);
  });

  it("refuses two servers of one name, and a file that isn't one", () => {
    expect(() => read([npm, npm])).toThrow('two servers "web"');
    expect(() => launchServers("{}", "/work/shop")).toThrow('no "configurations"');
    expect(() => launchServers("{", "/work/shop")).toThrow("is not JSON");
  });
});

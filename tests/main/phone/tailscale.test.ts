import { expect, it } from "vitest";
import { type Run, Tailscale } from "../../../src/main/phone/tailscale.js";

const HOST = "studio-mac.example.ts.net";
const PORT = 47831;
const OURS = `http://127.0.0.1:${PORT}`;

const said = (answer: string | Error): string => {
  if (answer instanceof Error) throw answer;
  return answer;
};

const kindOf = (command: string): string => {
  if (command.startsWith("status")) return "status";
  return command.includes("--bg") ? "serve" : "other";
};

/** Tailscale's command as its source has it: it keeps what it serves, and says so as JSON. */
function fake(first: Record<string, unknown> | null = {}, answers: Record<string, string | Error> = {}) {
  const config = first ?? {};
  let saved = first !== null;
  const ran: string[] = [];
  const serves = (handlers: Record<string, unknown> | null) => {
    saved = true;
    config.TCP = handlers ? { 443: { HTTPS: true } } : undefined;
    config.Web = handlers ? { [`${HOST}:443`]: { Handlers: handlers } } : undefined;
  };
  const run: Run = async (_file, args) => {
    const command = args.join(" ");
    ran.push(command);
    const answer = answers[kindOf(command)];
    if (answer !== undefined) return said(answer);
    if (command === "serve status --json") return saved ? JSON.stringify(config) : "null\n";
    if (command === `serve --bg --yes --https=443 ${OURS}`) serves({ "/": { Proxy: OURS } });
    else if (command === "serve --yes --https=443 off") serves(null);
    else throw new Error(`Tailscale has no ${command}`);
    return "";
  };
  return { tailscale: new Tailscale(run), ran, config };
}
const missing = () => Object.assign(new Error("spawn tailscale ENOENT"), { code: "ENOENT" });

it("says whether Tailscale is installed, runs, and what this computer is called", async () => {
  const state = (answer: string | Error) => fake({}, { status: answer }).tailscale.state();
  expect(await state(missing())).toEqual({ state: "missing" });
  expect(await state(new Error("failed to connect to local Tailscale service"))).toEqual({ state: "stopped" });
  expect(await state('{"BackendState":"NeedsLogin"}')).toEqual({ state: "stopped" });
  expect(await state(`{"BackendState":"Running","Self":{"DNSName":"${HOST}."}}`)).toEqual({
    state: "running",
    host: HOST,
  });
});

it("asks for the address also where Tailscale never served anything", async () => {
  const { tailscale } = fake(null);
  expect(await tailscale.serve(HOST, PORT)).toEqual({ state: "works" });
});

it("asks for the address once, and takes back only its own", async () => {
  const { tailscale, ran, config } = fake();
  expect(await tailscale.serve(HOST, PORT)).toEqual({ state: "works" });
  expect(await tailscale.serve(HOST, PORT)).toEqual({ state: "works" });
  expect(ran.filter((c) => c.includes("--bg"))).toHaveLength(1);
  await tailscale.stop(HOST, PORT);
  expect(config.Web).toBeUndefined();
});

it("leaves an address that already goes somewhere else alone", async () => {
  for (const Handlers of [
    { "/": { Proxy: "http://127.0.0.1:3000" } },
    { "/": { Proxy: OURS }, "/notes": { Path: "/x" } },
  ]) {
    const { tailscale, ran } = fake({ TCP: { 443: { HTTPS: true } }, Web: { [`${HOST}:443`]: { Handlers } } });
    expect(await tailscale.serve(HOST, PORT)).toMatchObject({ state: "failed" });
    await tailscale.stop(HOST, PORT);
    expect(ran.every((c) => c === "serve status --json")).toBe(true);
  }
  const forwarded = fake({ TCP: { 443: { TCPForward: "127.0.0.1:22" } } });
  expect(await forwarded.tailscale.serve(HOST, PORT)).toEqual({
    state: "failed",
    why: `https://${HOST} already goes to 127.0.0.1:22.`,
  });
});

it("never leaves the address open to the internet", async () => {
  const { tailscale, config } = fake();
  await tailscale.serve(HOST, PORT);
  config.AllowFunnel = { [`${HOST}:443`]: true };
  expect(await tailscale.serve(HOST, PORT)).toMatchObject({ state: "failed" });
  expect(config.Web).toBeUndefined();
});

it("gives Tailscale's page when HTTPS is off for your devices, and its words when it refuses", async () => {
  const url = "https://login.tailscale.com/f/serve?node=n1";
  const asks = fake({}, { serve: `\nServe is not enabled on your tailnet.\nTo enable, visit:\n\n         ${url}\n\n` });
  expect(await asks.tailscale.serve(HOST, PORT)).toEqual({ state: "consent", url });
  const denied = Object.assign(new Error("Command failed"), { stderr: "Access denied: serve config denied\n" });
  expect(await fake({}, { serve: denied }).tailscale.serve(HOST, PORT)).toEqual({
    state: "failed",
    why: "Access denied: serve config denied",
  });
});

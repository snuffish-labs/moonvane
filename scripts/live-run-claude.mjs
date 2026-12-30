// The Claude Code that `npm run live` starts, plain and through the app: the real one, with the same settings for both
// and nothing of the user's own but the sign-in. It writes what went through, and when, to a file of its own.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const { claude, home, log, model } = JSON.parse(process.env.MOONVANE_LIVE_RUN ?? "");
const args = process.argv.slice(2);
const env = { ...process.env, HOME: home, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
// The app runs in a home of its own, where no sign-in is.
delete env.CFFIXED_USER_HOME;
delete env.XDG_CONFIG_HOME;
if (!args.includes("stream-json")) process.exit(spawnSync(claude, args, { env, stdio: "inherit" }).status ?? 1);

const SAME = { "--model": model, "--permission-mode": "auto", "--setting-sources": "" };
const same = Object.entries(SAME).map(([name, value]) => `${name}=${value}`);
const own = args.filter((arg, at) => !(arg.split("=")[0] in SAME) && !(args[at - 1] in SAME));
const extra = ["--strict-mcp-config", "--no-session-persistence"].filter((arg) => !own.includes(arg));

const file = join(log, `${Date.now()}-${process.pid}.jsonl`);
const note = (what) => appendFileSync(file, `${JSON.stringify({ at: Date.now(), ...what })}\n`);
note({ kind: "start" });

const child = spawn(claude, [...own, ...same, ...extra], { env, stdio: ["pipe", "pipe", "inherit"] });
child.on("exit", (code) => process.exit(code ?? 1));
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => child.kill(signal));

/** Passes each line on first, so that the notes slow nothing. */
function pass(from, to, heard) {
  createInterface({ input: from })
    .on("line", (line) => {
      to.write(`${line}\n`);
      heard(JSON.parse(line));
    })
    .on("close", () => to.end());
}

pass(process.stdin, child.stdin, (msg) => {
  if (msg.type === "user") note({ kind: "said" });
  else if (msg.type === "control_request") note({ kind: "asked", what: msg.request.subtype });
});

/** What a message of Claude Code's says, by its type; nothing of the rest. */
const HEARD = {
  system: ({ subtype, tools }) => (subtype === "init" ? [{ kind: "init", tools }] : []),
  stream_event: ({ event }) => {
    if (event.type === "message_start") return [{ kind: "request", usage: event.message.usage }];
    return event.delta?.type === "text_delta" ? [{ kind: "text" }] : [];
  },
  assistant: ({ message }) =>
    message.content
      .filter(({ type }) => type === "tool_use")
      .map(({ id, name, input }) => ({ kind: "tool", id, name, input })),
  user: ({ message }) =>
    (Array.isArray(message.content) ? message.content : [])
      .filter((part) => part.type === "tool_result" && part.is_error)
      .map((part) => ({ kind: "failed", id: part.tool_use_id })),
  result: ({ is_error, subtype, result, num_turns, total_cost_usd, modelUsage }) => [
    {
      ...{ kind: "result", error: is_error, words: result ?? subtype },
      ...{ turns: num_turns, usd: total_cost_usd, modelUsage },
    },
  ],
};
pass(child.stdout, process.stdout, (msg) => {
  for (const what of HEARD[msg.type]?.(msg) ?? []) note(what);
});

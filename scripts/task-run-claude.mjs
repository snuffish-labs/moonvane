// The stand-in for Claude Code that `npm run tasks` gives the built app. It answers at once, so every wait the run
// measures is MoonVane's own, and writes down when it heard what, in `heard` in the home folder.
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

if (!process.argv.includes("stream-json")) {
  process.stdout.write("2.1.0 (Claude Code)\n");
  process.exit();
}
const home = process.env.HOME ?? "";
const id = randomUUID();
// Claude Code keeps each conversation here, and MoonVane reads it for History and for what a session said before.
const folder = join(home, ".claude", "projects", process.cwd().replace(/[^a-zA-Z0-9]/g, "-"));
mkdirSync(folder, { recursive: true });
const say = (message) => process.stdout.write(`${JSON.stringify({ session_id: id, ...message })}\n`);
let parentUuid = null;
function keep(type, message) {
  const uuid = randomUUID();
  const entry = { type, uuid, parentUuid, isSidechain: false, cwd: process.cwd(), sessionId: id, message };
  appendFileSync(join(folder, `${id}.jsonl`), `${JSON.stringify({ ...entry, timestamp: new Date().toISOString() })}\n`);
  parentUuid = uuid;
  return uuid;
}

const answers = new Map();
/** Asks MoonVane whether a tool may run, as Claude Code does, and waits for the answer. */
const ask = (tool_name, input) =>
  new Promise((done) => {
    const request_id = randomUUID();
    answers.set(request_id, done);
    const request = { subtype: "can_use_tool", tool_name, input, tool_use_id: `t${request_id}` };
    say({ type: "control_request", request_id, request });
  });

const STORE = {
  question: "Which store?",
  header: "Store",
  multiSelect: false,
  options: [
    { label: "Redis", description: "Fast, one more service." },
    { label: "Postgres", description: "Already there." },
  ],
};

/** Changes every line whose number divides by `every`, in each file the run made in `folder`. */
function changeFiles(folder, every) {
  const all = readdirSync(join(process.cwd(), folder), { withFileTypes: true });
  for (const { name } of all.filter((one) => one.isFile())) {
    const file = join(process.cwd(), folder, name);
    writeFileSync(
      file,
      readFileSync(file, "utf8").replace(/= (\d+);/g, (all, d) => (d % every ? all : `= ${d} + 1;`)),
    );
  }
}

/** A turn Claude takes by itself: words, code and a finished command. */
function longTurn(n) {
  const words = `Turn ${n} of the long one. ${"The refund goes back to the card it came from. ".repeat(6)}`;
  const code = `\n\n\`\`\`ts\nexport function refund${n}(order: Order): Money {\n  return order.total - order.fee;\n}\n\`\`\`\n`;
  const tool = { type: "tool_use", id: `t${n}${id}`, name: "Bash", input: { command: `npm test -- ${n}` } };
  const message = {
    id: `m${randomUUID()}`,
    role: "assistant",
    model: "stand-in",
    content: [{ type: "text", text: words + code }, tool],
  };
  say({ type: "assistant", uuid: keep("assistant", message), message, parent_tool_use_id: null });
  const result = { role: "user", content: [{ type: "tool_result", tool_use_id: tool.id, content: "ok\n".repeat(40) }] };
  say({ type: "user", uuid: keep("user", result), message: result, parent_tool_use_id: null });
}

let turns = 0;
let results = 0;
// A session's cost so far, as Claude Code says it. MoonVane reads the session's name when a turn has cost something,
// so a turn that costs nothing would leave the row with its folder's name.
const result = () => ({
  type: "result",
  subtype: "success",
  result: "",
  total_cost_usd: ++results / 1000,
  duration_ms: 1,
  usage: {},
  modelUsage: {},
});
async function turn(user) {
  const raw = user.message.content;
  const text = typeof raw === "string" ? raw : raw.map((part) => part.text ?? "").join("");
  // Before it says it started: MoonVane reads the conversation as soon as it knows which one it is.
  keep("user", user.message);
  if (turns++ === 0) {
    const init = { cwd: process.cwd(), tools: [], mcp_servers: [], model: "stand-in", permissionMode: "default" };
    say({ type: "system", subtype: "init", ...init, slash_commands: [], apiKeySource: "none" });
  }
  if (text.includes("approval")) await ask("Bash", { command: "npm test", description: "Run the tests" });
  if (text.includes("question")) await ask("AskUserQuestion", { questions: [STORE] });
  if (text.includes("change")) changeFiles("src", 7);
  // A change of ordinary size: many files, with a little in each.
  if (text.includes("many")) changeFiles(join("src", "many"), 50);
  const answer = `Answered: ${text.slice(0, 40)}`;
  const message = {
    id: `m${randomUUID()}`,
    role: "assistant",
    model: "stand-in",
    content: [{ type: "text", text: answer }],
  };
  const event = (event) => say({ type: "stream_event", parent_tool_use_id: null, uuid: randomUUID(), event });
  event({ type: "message_start", message: { ...message, content: [], usage: {} } });
  event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: answer } });
  event({ type: "content_block_stop", index: 0 });
  say({ type: "assistant", uuid: keep("assistant", message), message, parent_tool_use_id: null });
  event({ type: "message_stop" });
  say({ ...result(), num_turns: 1 });
  if (!text.includes("A long one")) return;
  for (let n = 1; n <= 150; n++) longTurn(n);
  say({ ...result(), num_turns: 150 });
}

let last = Promise.resolve();
createInterface({ input: process.stdin })
  .on("line", (line) => {
    const heard = JSON.parse(line);
    appendFileSync(join(home, "heard"), `${JSON.stringify({ at: Date.now(), type: heard.type })}\n`);
    if (heard.type === "user") last = last.then(() => turn(heard));
    else if (heard.type === "control_response") answers.get(heard.response.request_id)?.(heard.response);
    else if (heard.type === "control_request") {
      const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
      const wait = heard.request.subtype === "initialize" ? Number(process.env.TASKS_START_MS ?? 0) : 0;
      const known = heard.request.subtype !== "get_context_usage";
      const answer = known
        ? { subtype: "success", response }
        : { subtype: "error", error: "The stand-in keeps no count" };
      setTimeout(() => say({ type: "control_response", response: { ...answer, request_id: heard.request_id } }), wait);
    }
  })
  .on("close", () => process.exit());

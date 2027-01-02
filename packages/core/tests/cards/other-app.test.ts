import type { CanUseTool, HookCallback } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import { CardBroker } from "../../src/cards/cards.js";
import { otherAppKind } from "../../src/cards/other-app.js";
import { askBeforeOpening } from "../../src/cards/sends.js";
import { asClaudeCanUseTool } from "../../src/claude-code/permissions.js";
import { type ApprovalCard, type Card, OPEN_OTHER_APP_TOOL, USE_OTHER_APP_TOOL } from "../../src/protocol.js";

const calculator = { id: "com.apple.calculator", name: "Calculator" };
const mail = { id: "com.apple.mail", name: "Mail" };

/** A session's hook and the broker its cards go to. */
function session({ scheduled = false } = {}) {
  const cards: Card[] = [];
  const events = { onAlways: () => undefined, onCard: (c: Card) => void cards.push(c), onClosed: () => undefined };
  const broker = new CardBroker(events, new Set(), "/repo", () => []);
  const canUseTool = asClaudeCanUseTool(broker);
  const hook = askBeforeOpening(broker, scheduled)[0]?.hooks[0] as HookCallback;
  const { signal } = new AbortController();
  let calls = 0;
  const before = (tool: string, given: object) => {
    calls += 1;
    const input = { hook_event_name: "PreToolUse", cwd: "/repo", tool_name: tool, tool_input: given };
    return hook({ ...input, tool_use_id: `t${calls}` } as never, `t${calls}`, { signal });
  };
  const canUse = (tool: string, given: Record<string, unknown>, more: object = {}) => {
    const suggestions = [{ type: "addRules", behavior: "allow", destination: "session", rules: [{ toolName: tool }] }];
    return canUseTool(tool, given, {
      ...{ signal, toolUseID: `t${calls}`, suggestions, ...more },
    } as unknown as Parameters<CanUseTool>[2]);
  };
  const last = () => cards.at(-1) as ApprovalCard;
  return { broker, cards, before, canUse, last };
}

describe("opening another app", () => {
  it("asks before Claude Code decides, so also in a mode that asks for nothing", async () => {
    const { broker, before, canUse, last } = session();
    const said = before(OPEN_OTHER_APP_TOOL, calculator);
    expect(last()).toMatchObject({ app: calculator, detail: calculator.id });
    broker.answer(last().id, { decision: "allow" });
    const { hookSpecificOutput } = (await said) as { hookSpecificOutput: Record<string, string> };
    expect(hookSpecificOutput.permissionDecision).toBe("ask");
    // The call it asked about goes on without a second card.
    const decisionReason = hookSpecificOutput.permissionDecisionReason;
    await expect(canUse(OPEN_OTHER_APP_TOOL, calculator, { decisionReason })).resolves.toMatchObject({
      behavior: "allow",
    });
  });

  it("is refused when you deny it", async () => {
    const { broker, before, last } = session();
    const said = before(OPEN_OTHER_APP_TOOL, calculator);
    broker.answer(last().id, { decision: "deny" });
    expect(await said).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  });

  it("says on the card that an app can run commands", () => {
    const { before, last } = session();
    void before(OPEN_OTHER_APP_TOOL, { id: "com.jetbrains.WebStorm", name: "WebStorm" });
    expect(last().app).toEqual({ id: "com.jetbrains.WebStorm", name: "WebStorm", runsCommands: true });
  });

  it.each(["org.gnome.Terminal", "/usr/bin/konsole", "code_code", "debian-xterm", "/opt/idea/bin/idea.sh"])(
    "says so of %s on Linux",
    (id) => {
      const { before, last } = session();
      void before(OPEN_OTHER_APP_TOOL, { id, name: "An app" });
      expect(last().app).toMatchObject({ runsCommands: true });
    },
  );

  it("goes without a card after Always, for that app alone", async () => {
    const { broker, cards, before, canUse, last } = session();
    const first = before(OPEN_OTHER_APP_TOOL, calculator);
    expect(last().rule).toBe("opening Calculator (com.apple.calculator)");
    broker.answer(last().id, { decision: "always" });
    await first;
    const again = (await before(OPEN_OTHER_APP_TOOL, calculator)) as { hookSpecificOutput: Record<string, string> };
    const decisionReason = again.hookSpecificOutput.permissionDecisionReason;
    await expect(canUse(OPEN_OTHER_APP_TOOL, calculator, { decisionReason })).resolves.toMatchObject({
      behavior: "allow",
    });
    expect(cards).toHaveLength(1);
    // An app that only calls itself the same is another one.
    void before(OPEN_OTHER_APP_TOOL, { ...mail, name: "Calculator" });
    expect(cards).toHaveLength(2);
  });
});

it("asks in a scheduled run also for an app you always allow, on a card without Always", async () => {
  const { broker, cards, before, canUse, last } = session({ scheduled: true });
  const kinds = [otherAppKind(OPEN_OTHER_APP_TOOL, calculator)].filter((kind) => kind !== null);
  expect(kinds).toHaveLength(1);
  broker.allow({ kinds });
  for (const asked of [1, 2]) {
    const said = before(OPEN_OTHER_APP_TOOL, calculator);
    expect(cards).toHaveLength(asked);
    expect(last()).toMatchObject({ app: calculator, rule: null });
    expect(broker.answer(last().id, { decision: "always" })).toBe(false);
    broker.answer(last().id, { decision: "allow" });
    const { hookSpecificOutput } = (await said) as { hookSpecificOutput: Record<string, string> };
    const decisionReason = hookSpecificOutput.permissionDecisionReason;
    await expect(canUse(OPEN_OTHER_APP_TOOL, calculator, { decisionReason })).resolves.toMatchObject({
      behavior: "allow",
    });
  }
  expect(cards).toHaveLength(2);
});

it("says on the card where the app is when Claude does, and Always covers no other copy", async () => {
  const { broker, cards, before, last } = session();
  const first = before(OPEN_OTHER_APP_TOOL, calculator);
  broker.answer(last().id, { decision: "always" });
  await first;
  void before(OPEN_OTHER_APP_TOOL, { ...calculator, path: "/repo/dist/Calculator.app" });
  expect(cards).toHaveLength(2);
  expect(last()).toMatchObject({
    detail: "com.apple.calculator\n/repo/dist/Calculator.app",
    rule: "opening Calculator (com.apple.calculator) at /repo/dist/Calculator.app",
  });
});

it("asks again under an app's own name after an Always under another", async () => {
  const { broker, cards, before, last } = session();
  const first = before(OPEN_OTHER_APP_TOOL, { ...mail, name: "Calculator" });
  broker.answer(last().id, { decision: "always" });
  await first;
  void before(OPEN_OTHER_APP_TOOL, mail);
  expect(cards).toHaveLength(2);
});

it("says each step in words on the card of a call that uses an app", () => {
  const { canUse, last } = session();
  const seven = { on: 3, name: "7" };
  const steps = [
    { do: "click", ...seven },
    { do: "type", text: "8\n" },
    { do: "click", on: 5, name: "" },
    { do: "scroll", ...seven, pages: -1 },
  ];
  void canUse(USE_OTHER_APP_TOOL, { ...calculator, steps });
  expect(last().detail).toBe(
    'In Calculator (com.apple.calculator):\nClick "7"\nType "8⏎"\nClick [5], which has no name\nScroll up at "7"',
  );
  expect(last().uses).toEqual(calculator);
});

it("Always on clicks in one app covers that app alone, and not opening it", async () => {
  const { broker, cards, before, canUse, last } = session();
  const steps = [{ do: "click" }];
  void canUse(USE_OTHER_APP_TOOL, { ...calculator, steps });
  expect(last()).toMatchObject({ rule: "clicks and keys in Calculator (com.apple.calculator)" });
  expect(last().app).toBeUndefined();
  broker.answer(last().id, { decision: "always" });
  await expect(canUse(USE_OTHER_APP_TOOL, { ...calculator, steps: [] })).resolves.toMatchObject({ behavior: "allow" });
  expect(cards).toHaveLength(1);
  void canUse(USE_OTHER_APP_TOOL, { ...mail, steps });
  expect(cards).toHaveLength(2);
  void before(OPEN_OTHER_APP_TOOL, calculator);
  expect(cards).toHaveLength(3);
});

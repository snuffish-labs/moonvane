import { expect, it, vi } from "vitest";
import { toClaudeMcpServer } from "../../src/claude-code/feature.js";
import { AppCalls } from "../../src/session/app-tools.js";
import { findingsToolGroup } from "../../src/session/findings-tool.js";

type Answer = { content: [{ text: string }]; isError?: boolean };

/** Calls the tool the way Claude Code does: JSON-RPC to its in-process MCP server. */
async function handIn(args: Record<string, unknown>) {
  const calls: AppCalls = new AppCalls((msg) => {
    if (msg.type === "app") calls.answer({ type: "app-answered", ask: msg.ask, text: "Shown." });
  });
  const ask = vi.spyOn(calls, "ask");
  const { instance } = toClaudeMcpServer(findingsToolGroup(calls));
  let answered: (answer: Answer) => void = () => undefined;
  const answer = new Promise<Answer>((resolve) => {
    answered = resolve;
  });
  const transport = {
    onmessage: undefined as ((message: object) => void) | undefined,
    start: async () => undefined,
    close: async () => undefined,
    send: async (message: object) => answered((message as { result: Answer }).result),
  };
  await instance.connect(transport as unknown as Parameters<typeof instance.connect>[0]);
  const params = { name: "hand_in_findings", arguments: args };
  transport.onmessage?.({ jsonrpc: "2.0", id: 1, method: "tools/call", params });
  return { answer: await answer, ask };
}

it("hands in a review of the folder's own changes without a pull request", async () => {
  const { ask, answer } = await handIn({ by: "team-review", findings: [] });
  expect(ask).toHaveBeenCalledExactlyOnceWith({ tool: "hand_in_findings", by: "team-review", findings: [] });
  expect(answer.content[0].text).toBe("Shown.");
});

it("asks for the commit of a pull request it reviewed, and hands nothing in without it", async () => {
  const [commit, given] = ["a".repeat(40), { pull: 7, by: "team-review", findings: [] }];
  const without = await handIn(given);
  expect(without.ask).not.toHaveBeenCalled();
  expect(without.answer).toMatchObject({
    isError: true,
    content: [{ text: expect.stringContaining("the commit too") }],
  });
  expect((await handIn({ ...given, commit })).ask).toHaveBeenCalledExactlyOnceWith({
    tool: "hand_in_findings",
    ...{ ...given, commit },
  });
});

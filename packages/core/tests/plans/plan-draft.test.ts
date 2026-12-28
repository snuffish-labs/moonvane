import type { Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it } from "vitest";
import type { PlanDraft } from "../../src/plans/plan.js";
import {
  changeOf,
  changeReadRequest,
  DRAFT_TIMEOUT_MS,
  draftOf,
  draftReadRequest,
  editedDraftOf,
} from "../../src/plans/plan-draft.js";
import { type ReadOnlyRequest, runReadOnly } from "../../src/read-only/read-only.js";

const init = { type: "system", subtype: "init", apiKeySource: "none" } as unknown as SDKMessage;
const goal = "Rewrite the checkout as one page";
const answer = {
  name: "Checkout rewrite",
  phases: [
    { name: "Map the cart", steps: ["List what reads src/cart.ts", "Write its states to docs/cart.md"] },
    { name: "One-page checkout", steps: ["Put address and payment on one page"] },
  ],
};

/** Runs `request` against a Claude that answers with `output`; what it was asked, and its answer. */
async function run(request: ReadOnlyRequest, output: unknown) {
  const asked: { prompt: string; options: Options }[] = [];
  const done = await runReadOnly(request, {
    claudePath: "claude",
    env: {},
    query: async function* (params) {
      asked.push(params);
      yield init;
      yield { type: "result", subtype: "success", structured_output: output } as unknown as SDKMessage;
    },
  });
  return { asked: asked[0], output: done.structuredOutput };
}

describe("draftReadRequest", () => {
  it("reads the folder read-only, resumes no session, and gets the plan as data with the user's goal", async () => {
    const request = draftReadRequest({ cwd: "/work/shop-web", goal });
    const { asked, output } = await run(request, answer);
    expect(draftOf(output, goal)).toEqual({ ...answer, goal });
    expect(asked?.options).toMatchObject({
      cwd: "/work/shop-web",
      persistSession: false,
      settingSources: [],
      tools: ["Read", "Grep", "Glob"],
      allowedTools: ["Read", "Grep", "Glob"],
      permissionMode: "dontAsk",
      outputFormat: { type: "json_schema" },
    });
    expect(asked?.options).not.toHaveProperty("resume");
    expect(asked?.options).not.toHaveProperty("forkSession");
    expect(asked?.prompt.endsWith(`\n${goal}`)).toBe(true);
    expect(request.timeoutMs).toBe(DRAFT_TIMEOUT_MS);
  });

  it("tells Claude to flag goals that are far too big for one plan and parses the optional note (PL15)", async () => {
    const request = draftReadRequest({
      cwd: "/work/shop-web",
      goal: "Build a web app, an iPhone app, and get SOC 2 security certification",
    });
    expect(request.prompt).toMatch(/too (?:big|large|much)/i);
    const withNote = {
      ...answer,
      note: "This goal spans separate products and an external certification; consider splitting it into smaller plans.",
    };
    const { output } = await run(request, withNote);
    expect(draftOf(output, "Big goal")).toEqual({
      ...answer,
      goal: "Big goal",
      note: "This goal spans separate products and an external certification; consider splitting it into smaller plans.",
    });
  });
});

describe("changeReadRequest", () => {
  it("reads as a draft does, with the plan now and the change in the user's words, and says what it did", async () => {
    const draft = { ...answer, goal };
    const asked = "Split phase 2";
    const request = changeReadRequest({ cwd: "/work/shop-web", draft, asked });
    const did = "Claude split phase 2 into two and kept the rest.";
    const got = await run(request, { ...answer, did });
    expect(changeOf(got.output, draft)).toEqual({ plan: draft, did });
    expect(got.asked?.options).toMatchObject({ persistSession: false, tools: ["Read", "Grep", "Glob"] });
    expect(got.asked?.options).not.toHaveProperty("resume");
    for (const said of [goal, answer.name, ...answer.phases.flatMap((p) => [p.name, ...p.steps])])
      expect(got.asked?.prompt).toContain(said);
    expect(got.asked?.prompt.endsWith(`\n${asked}`)).toBe(true);
  });
});

describe("changeOf", () => {
  const before = { ...answer, goal };

  it("takes back a phase that was unfinished before as it was, and refuses one that wasn't", () => {
    const [map, page] = answer.phases;
    const bare = { name: "Turn it on", steps: [] };
    const nameless = { name: "", steps: ["Remove the old pages"] };
    const sent = { name: "", goal, phases: [map, page, bare, nameless] as PlanDraft["phases"] };
    const did = "Claude moved phase 2 first.";
    const phases = [page, map, bare, nameless];
    expect(changeOf({ name: "", phases, did }, sent)).toEqual({ plan: { name: "", goal, phases }, did });
    expect(() => changeOf({ ...answer, phases: [map, { ...page, steps: [] }, bare], did }, sent)).toThrow(
      "phase 2 has no steps",
    );
    expect(() => changeOf({ ...answer, phases: [map, bare], did }, before)).toThrow("phase 2 has no steps");
    expect(() => changeOf({ ...answer, name: "", did }, before)).toThrow("it has no name");
  });

  it("refuses an answer that isn't a whole plan, or doesn't say what changed", () => {
    expect(() => changeOf({ name: "A", phases: [], did: "Removed it all." }, before)).toThrow("it has no phases");
    expect(() => changeOf({ ...answer, did: " " }, before)).toThrow("it doesn't say what it changed");
    expect(() => changeOf(answer, before)).toThrow("what it says it changed isn't text");
  });
});

describe("editedDraftOf", () => {
  it("takes a half-written plan from the page, and nothing that isn't one", () => {
    const half = { name: "", goal: null, phases: [{ name: "Map the cart", steps: [""] }] };
    expect(editedDraftOf(half)).toEqual({ name: "", goal: null, phases: [{ name: "Map the cart", steps: [] }] });
    expect(() => editedDraftOf(null)).toThrow("goal must be text or null");
    expect(() => editedDraftOf({ ...half, phases: undefined })).toThrow("without phases");
    expect(() => editedDraftOf({ ...half, phases: Array(41).fill(half.phases[0]) })).toThrow("more than 40 phases");
  });
});

describe("draftOf", () => {
  const phase = { name: "Map", steps: ["List"] };

  it("puts each text on one line and drops blank steps", () => {
    const messy = { name: " Checkout\nrewrite ", phases: [{ name: "Map\tthe cart", steps: ["  List\n  it ", " "] }] };
    expect(draftOf(messy, null)).toEqual({
      name: "Checkout rewrite",
      goal: null,
      phases: [{ name: "Map the cart", steps: ["List it"] }],
    });
  });

  it.each([
    ["no answer", undefined, "it came back without phases"],
    ["no phases", { name: "A", phases: [] }, "it has no phases"],
    ["no name", { name: " ", phases: [phase] }, "it has no name"],
    ["a name that isn't text", { name: 3, phases: [phase] }, "the plan's name isn't text"],
    ["a phase without a name", { name: "A", phases: [phase, { name: "", steps: ["x"] }] }, "phase 2 has no name"],
    ["a phase without steps", { name: "A", phases: [{ name: "Map", steps: [" "] }] }, "phase 1 has no steps"],
    ["steps that aren't a list", { name: "A", phases: [{ name: "Map", steps: "x" }] }, "phase 1 came without steps"],
    ["a step that isn't text", { name: "A", phases: [{ name: "Map", steps: [1] }] }, "a step of phase 1 isn't text"],
    ["too many phases", { name: "A", phases: Array(41).fill(phase) }, "it has more than 40 phases"],
    ["too many steps", { name: "A", phases: [{ name: "Map", steps: Array(41).fill("x") }] }, "more than 40 steps"],
    ["a step that runs on", { name: "A", phases: [{ name: "Map", steps: ["x".repeat(1001)] }] }, "longer than 1000"],
  ])("refuses %s and says why", (_what, output, why) => {
    expect(() => draftOf(output, null)).toThrow(why);
  });
});

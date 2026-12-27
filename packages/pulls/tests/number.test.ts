import { expect, it } from "vitest";
import { hostOfKey, numberOf, numberOfKey } from "../src/number.js";

it("writes a pull request's number as its host does", () => {
  expect([numberOf({ id: 7 }), numberOf({ host: "github", id: 7 })]).toEqual(["!7", "#7"]);
  // GitHub numbers its repositories, and Azure DevOps gives each a GUID.
  const guid = { repositoryId: "0f3c1a52-7d1e-4b0a-9a55-2f6f0b0a7c11", id: 7 };
  expect([hostOfKey(guid), numberOfKey(guid)]).toEqual([undefined, "!7"]);
  expect([hostOfKey({ repositoryId: "501" }), numberOfKey({ repositoryId: "501", id: 7 })]).toEqual(["github", "#7"]);
});

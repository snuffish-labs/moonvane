import { expect, it } from "vitest";
import { remoteOf } from "../../src/api/get.js";

it("fetches from the repository's Azure DevOps address", () => {
  const pull = { organization: "shop", project: "Payments", repository: "web shop" };
  expect(remoteOf(pull)).toBe("https://dev.azure.com/shop/Payments/_git/web%20shop");
});

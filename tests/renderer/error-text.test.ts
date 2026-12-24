import { expect, it } from "vitest";
import { errorText } from "../../src/renderer/error-text.js";

it("says what an error says, without the words Electron puts before one from main", () => {
  expect(errorText(new Error("Error invoking remote method 'pulls:post': Error: TF401179: not active"))).toBe(
    "TF401179: not active",
  );
  expect(errorText(new Error("Error invoking remote method 'pulls:post': TypeError: no pull"))).toBe(
    "TypeError: no pull",
  );
  expect(errorText(new Error("the list has no end"))).toBe("the list has no end");
  expect(errorText("only words")).toBe("only words");
});

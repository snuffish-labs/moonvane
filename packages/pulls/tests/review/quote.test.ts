import { expect, it } from "vitest";
import { quoteOf } from "../../src/review/quote.js";

it("quotes where a part starts and ends, and says when there is more between", () => {
  expect(quoteOf("  retry(3) ")).toBe("retry(3)");
  expect(quoteOf("retry(3);\n  return ok")).toBe("retry(3);\nreturn ok");
  expect(quoteOf("retry(3);\n\n  log();\n  return ok")).toBe("retry(3);\n… return ok");
  // Lines the window has folded away count as one it can't show.
  expect(quoteOf("retry(3);\n…\n  return ok")).toBe("retry(3);\n… return ok");
  expect(quoteOf("\n retry(3);\n ")).toBe("retry(3);");
  expect(quoteOf(" \n ")).toBeNull();
});

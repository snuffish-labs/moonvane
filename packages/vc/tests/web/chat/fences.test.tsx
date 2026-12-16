// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ChatItem } from "../../../src/web/chat/ChatItem";
import { splitFences } from "../../../src/web/chat/fences";

afterEach(cleanup);

describe("splitFences", () => {
  it("splits text and code, keeping the language", () => {
    expect(splitFences("look:\n```markdown\n# Title\n- item1\n```\nthanks")).toEqual([
      { kind: "text", text: "look:" },
      { kind: "code", lang: "markdown", code: "# Title\n- item1" },
      { kind: "text", text: "thanks" },
    ]);
  });

  it("runs an unclosed block to the end", () => {
    expect(splitFences("```\na\nb")).toEqual([{ kind: "code", lang: null, code: "a\nb" }]);
  });
});

describe("a user message with a fence", () => {
  it("shows the block as code and the rest as text", () => {
    const message = { id: "u", role: "user", parts: [{ type: "text", content: "see:\n```md\n# Title\n```" }] };
    const { container } = render(<ChatItem message={message as never} />);
    const code = container.querySelector(".msg-user .code-block pre code");
    expect(code?.textContent).toBe("# Title");
    expect(code?.className).toBe("language-md");
    expect(container.querySelector(".msg-user")?.textContent).toContain("see:");
    expect(container.querySelector(".msg-user")?.textContent).not.toContain("```");
  });
});

import { MESSAGE_CHARS } from "@moonvane/core/protocol";
import { describe, expect, it, vi } from "vitest";
import { sendTemplate, templateMessage } from "../../../src/renderer/parts/use-template.js";
import type { TemplateRef } from "../../../src/shared/templates.js";

const SHOP = "/work/shop-web";
const LATE = '# $data: {"days":[]}\nsurface "late" title="Late orders by week" {\n  text "Run ```npm test```"\n}\n';
const REFUNDS = 'surface "refunds" title="Refund reasons" {\n  text "Damaged in the post"\n}\n';
const own = { shelf: "own", file: "refund-reasons.kdl", name: "Refund reasons" } as const;
const project = {
  shelf: "project",
  folder: SHOP,
  file: "late-orders-by-week.kdl",
  name: "Late orders by week",
} as const;
const unread = async (): Promise<string> => {
  throw new Error("The message needs no source");
};

describe("what a session is sent to use a template", () => {
  it("carries one of your own in the message, wherever the session works and whenever it started", async () => {
    const read = vi.fn(async (_at: TemplateRef, _alone?: boolean) => REFUNDS);
    for (const cwd of [SHOP, "/work/docs-site", null]) {
      expect(await templateMessage(read, own, cwd, " For week 52\n")).toBe(
        [
          "Start a surface from my template “Refund reasons”.",
          "Its source is below.",
          "",
          "```kdl",
          REFUNDS.trimEnd(),
          "```",
          "",
          "Open it with `surface_open`, with an `id` of your own and this case's content. A `# $data:` line it begins with is example data, not this case's.",
          "",
          "For week 52",
        ].join("\n"),
      );
    }
    expect(read).toHaveBeenCalledWith({ shelf: "own", file: "refund-reasons.kdl" }, true);
  });

  it("has Claude get one of your own that is too large for a message, and say so when it can't", async () => {
    const large = `surface "s" {\n  text "${"x".repeat(MESSAGE_CHARS)}"\n}\n`;
    const message = await templateMessage(async () => large, own, SHOP, "For week 52");
    expect(message.split("\n")[1]).toBe(
      "It is too large for a message: get its source with `surface_template`, file `refund-reasons.kdl`. If you have no such tool, or it has no such file, say so and stop.",
    );
    expect(message.length).toBeLessThan(500);
    // What you wrote counts too: with it the message is over the size.
    const nearly = `surface "s" {\n  text "${"x".repeat(MESSAGE_CHARS - 400)}"\n}\n`;
    expect(await templateMessage(async () => nearly, own, SHOP, "")).toContain("Its source is below.");
    expect(await templateMessage(async () => nearly, own, SHOP, "y".repeat(400))).toContain("`surface_template`");
  });

  it("names the project's file to a session in that folder, whatever its size, and adds nothing you didn't write", async () => {
    expect(await templateMessage(unread, project, SHOP, "  ")).toBe(
      [
        "Start a surface from my template “Late orders by week”.",
        "Its source is the file `.moonvane/surfaces/late-orders-by-week.kdl` in this folder: read it.",
        "Open it with `surface_open`, with an `id` of your own and this case's content. A `# $data:` line it begins with is example data, not this case's.",
      ].join("\n"),
    );
  });

  it("carries a project's template to a session somewhere else, fenced past its own backticks", async () => {
    // Without the macros of the kit, which that session hasn't.
    const read = vi.fn(async (_at: TemplateRef, _alone?: boolean) => LATE);
    for (const cwd of ["/work/shop-web-fix-vat", null]) {
      const message = await templateMessage(read, project, cwd, "For week 52");
      expect(message).toContain(`Its source is below.\n\n\`\`\`\`kdl\n${LATE.trimEnd()}\n\`\`\`\`\n\nOpen it with`);
      expect(message.endsWith("\n\nFor week 52")).toBe(true);
    }
    expect(read).toHaveBeenCalledWith({ shelf: "project", folder: SHOP, file: "late-orders-by-week.kdl" }, true);
  });

  it("says why a project's template too large for one message can't go to a session somewhere else", async () => {
    const large = `surface "s" {\n  text "${"x".repeat(MESSAGE_CHARS)}"\n}\n`;
    await expect(templateMessage(async () => large, project, "/work/docs-site", "")).rejects.toThrow(
      "“Late orders by week” is too large for one message, and this session doesn't work in its project's folder.",
    );
    // One with macros can't move to your own shelf, which has none.
    const read = async (_at: TemplateRef, alone?: boolean) => (alone ? large : 'surface "s" { order-rows }');
    await expect(templateMessage(read, project, "/work/docs-site", "")).rejects.toThrow(
      "doesn't work in its project's folder. Use it in a session that does.",
    );
    // In its own folder Claude reads the file, so its size doesn't count.
    expect((await templateMessage(async () => large, project, SHOP, "")).length).toBeLessThan(400);
  });
});

describe("using a template", () => {
  it("sends the message, then records the use by the template's shelf and file", async () => {
    const did: string[] = [];
    const used = vi.fn(async (_at: TemplateRef) => void did.push("used"));
    const send = vi.fn(async (_message: string) => void did.push("sent"));
    await sendTemplate({ read: async () => REFUNDS, used }, own, { cwd: SHOP, wrote: "For week 52", send });
    expect(did).toEqual(["sent", "used"]);
    expect(send.mock.calls[0]?.[0]).toContain('text "Damaged in the post"');
    expect(used).toHaveBeenCalledWith({ shelf: "own", file: "refund-reasons.kdl" });
  });

  it("records no use of a template that couldn't be read or sent", async () => {
    const used = vi.fn(async () => undefined);
    const gone = async (): Promise<string> => {
      throw new Error("There is no template `late-orders-by-week.kdl`");
    };
    const send = vi.fn();
    await expect(sendTemplate({ read: gone, used }, project, { cwd: null, wrote: "", send })).rejects.toThrow(
      "There is no template",
    );
    expect(send).not.toHaveBeenCalled();
    const refuses = () => Promise.reject(new Error("The session has ended"));
    await expect(
      sendTemplate({ read: unread, used }, project, { cwd: SHOP, wrote: "", send: refuses }),
    ).rejects.toThrow("The session has ended");
    expect(used).not.toHaveBeenCalled();
  });
});

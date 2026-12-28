import { describe, expect, it } from "vitest";
import { avatarOf, avatarPicture, avatarRefOf } from "../../src/api/avatar.js";

const link = (href: unknown) => ({ _links: { avatar: { href } } });

describe("a person's picture", () => {
  it("is named by the organization and the descriptor of the link, and by nothing else of it", () => {
    const href = "https://dev.azure.com/shop/_apis/GraphProfile/MemberAvatars/aad.QWJj";
    expect(avatarOf("shop", link(href))).toEqual({ avatar: "shop/aad.QWJj" });
    for (const none of [{}, { _links: {} }, link(null), link("https://example.com/me.png")])
      expect(avatarOf("shop", none)).toEqual({});
  });

  it("is asked for by that name only", () => {
    expect(avatarRefOf("shop/aad.QWJj")).toEqual({ organization: "shop", descriptor: "aad.QWJj" });
    for (const wrong of [null, "", "shop", "shop/../x"]) expect(() => avatarRefOf(wrong)).toThrow("is named by");
  });

  it("comes as an image, and as an error when Azure DevOps sends something else", async () => {
    const asked = async (type: string | null) => {
      const headers = type === null ? {} : { "content-type": type };
      const answer = async () => new Response(Buffer.from("png"), { headers });
      return avatarPicture({ organization: "shop", descriptor: "aad.QWJj" }, "Bearer t", answer as typeof fetch);
    };
    expect(await asked("image/png; api-version=7.1")).toBe("data:image/png;base64,cG5n");
    await expect(asked("application/json")).rejects.toThrow("sent application/json for a person's picture");
    await expect(asked(null)).rejects.toThrow("sent no type for a person's picture");
  });
});

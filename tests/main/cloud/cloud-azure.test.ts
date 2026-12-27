import { expect, it, vi } from "vitest";
import { readAzurePull } from "../../../src/main/cloud/cloud-azure.js";

const SESSION = {
  repository: "dev.azure.com/contoso/shop web/shop-web",
  branch: "claude/csv-export",
  openedAt: 3_600_000,
};

it("is the branch's pull request, with its page on Azure DevOps", async () => {
  const pullFrom = vi.fn(async () => ({ id: 482, draft: true, head: null }));
  expect(await readAzurePull({ pullFrom }, SESSION)).toEqual({
    pull: {
      ...{ number: 482, draft: true, said: null },
      url: "https://dev.azure.com/contoso/shop%20web/_git/shop-web/pullrequest/482",
    },
  });
  expect(pullFrom).toHaveBeenCalledExactlyOnceWith({
    ...{ organization: "contoso", project: "shop web", repository: "shop-web", source: "claude/csv-export" },
    // Ten minutes before, as this computer's clock may be ahead of the server's.
    since: 3_000_000,
  });
});

it("says that it was completed or abandoned, and when", async () => {
  const ended = { how: "merged" as const, at: 4_000_000, into: "main" };
  expect(
    await readAzurePull({ pullFrom: async () => ({ id: 482, draft: false, head: null, ended }) }, SESSION),
  ).toMatchObject({
    pull: { ended },
  });
});

it("has none before Claude opened one, and says why it couldn't ask", async () => {
  expect(await readAzurePull({ pullFrom: async () => null }, SESSION)).toEqual({ pull: null });
  const signedOut = async () => {
    throw new Error("MoonVane is not signed in to Azure DevOps");
  };
  expect(await readAzurePull({ pullFrom: signedOut }, SESSION)).toEqual({
    unread: { kind: "failed", why: "MoonVane is not signed in to Azure DevOps" },
  });
});

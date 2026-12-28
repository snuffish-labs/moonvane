import { expect, it, vi } from "vitest";
import { openAzurePull, pullTextOf } from "../../../src/main/cloud/cloud-pull-open.js";

const SESSION = {
  ...{ repository: "dev.azure.com/contoso/shop web/shop-web", branch: "claude/csv-export", from: "main" },
  pushed: { sha: "9a40c57", subject: "Add a CSV export", at: 2, ahead: null },
  openedAt: 1000,
};
const TEXT = { title: "Export the list as CSV", description: "- With tests" };
const url = (id: number) => `https://dev.azure.com/contoso/shop%20web/_git/shop-web/pullrequest/${id}`;

const azure = (there: { id: number; draft: boolean } | null) => ({
  pullFrom: vi.fn(async () => there && { ...there, head: null }),
  openDraft: vi.fn(async () => ({ pull: { organization: "contoso", repositoryId: "r1", id: 482 }, already: false })),
});

it("opens a draft from the session's branch into the one it started from, with the words as they are", async () => {
  const devOps = azure(null);
  expect(await openAzurePull(devOps, SESSION, TEXT)).toEqual({
    pull: { number: 482, url: url(482), draft: true, said: null },
    already: false,
  });
  expect(devOps.openDraft).toHaveBeenCalledExactlyOnceWith({
    ...{ organization: "contoso", project: "shop web", repository: "shop-web" },
    ...{ source: "claude/csv-export", target: "main", ...TEXT },
  });
});

it("sends nothing when the branch has one, or when Azure DevOps can't say", async () => {
  const devOps = azure({ id: 479, draft: false });
  expect(await openAzurePull(devOps, SESSION, TEXT)).toEqual({
    pull: { number: 479, url: url(479), draft: false, said: null },
    already: true,
  });
  // One that came between the two reads.
  const late = azure(null);
  late.openDraft.mockResolvedValueOnce({
    pull: { organization: "contoso", repositoryId: "r1", id: 480 },
    already: true,
  });
  expect(await openAzurePull(late, SESSION, TEXT)).toMatchObject({ pull: { number: 480 }, already: true });
  devOps.pullFrom.mockRejectedValueOnce(new Error("MoonVane is not signed in to Azure DevOps"));
  await expect(openAzurePull(devOps, SESSION, TEXT)).rejects.toThrow("not signed in");
  expect(devOps.openDraft).not.toHaveBeenCalled();
});

it("asks nothing for a branch on GitHub, before the first push, or without the start branch", async () => {
  const devOps = azure(null);
  const open = (over: Partial<Parameters<typeof openAzurePull>[1]>) =>
    openAzurePull(devOps, { ...SESSION, ...over }, TEXT);
  await expect(open({ repository: "acme/shop-web" })).rejects.toThrow("on GitHub itself");
  await expect(open({ pushed: null })).rejects.toThrow("Nothing is pushed yet");
  await expect(open({ from: null })).rejects.toThrow("didn't know the branch");
  expect(devOps.pullFrom).not.toHaveBeenCalled();
});

it("takes only words that Azure DevOps takes whole", () => {
  expect(pullTextOf({ ...TEXT, more: 1 }, "azure")).toEqual(TEXT);
  for (const wrong of [null, { title: " ", description: "" }, { title: "Export" }])
    expect(() => pullTextOf(wrong, "azure")).toThrow("needs a title");
  expect(() => pullTextOf({ title: "t".repeat(401), description: "" }, "azure")).toThrow("400 characters");
  expect(() => pullTextOf({ title: "t", description: "d".repeat(4001) }, "azure")).toThrow("4000 at most");
});

import { describe, expect, it } from "vitest";
import { commentCounts } from "../../src/pulls/comment-counts.js";

const said = (...by: string[]) => by.map((id) => ({ commentType: "text", author: { id } }));
const thread = (status: string | undefined, comments: unknown[], extra = {}) => ({ id: 1, status, comments, ...extra });
const teammates = { me: "me", author: { id: "ana", name: "Ana" } };

describe("a pull request's comment counts", () => {
  it("are its open threads, and how many of yours were resolved or have an answer", () => {
    const threads = [
      thread("active", said("me")),
      thread("active", said("me", "ana")),
      // You asked on after the answer.
      thread("pending", said("me", "ana", "me")),
      thread("fixed", said("me")),
      thread("wontFix", said("me", "ana", "me")),
      thread("active", said("jonas", "me")),
      thread("closed", said("jonas")),
    ];
    expect(commentCounts(threads, teammates)).toEqual({ open: 4, yours: { answered: 3, all: 5 } });
  });

  it("leave out Azure DevOps' own notes and deleted threads and comments", () => {
    const note = { commentType: "system", author: { id: "ana" } };
    const threads = [
      thread(undefined, [note]),
      thread("active", [note, { commentType: "codeChange", author: { id: "ana" } }]),
      thread("active", said("ana"), { isDeleted: true }),
      thread(
        "active",
        said("ana").map((c) => ({ ...c, isDeleted: true })),
      ),
      // A deleted answer is none.
      thread("active", [...said("me"), ...said("ana").map((c) => ({ ...c, isDeleted: true }))]),
    ];
    expect(commentCounts(threads, teammates)).toEqual({ open: 1, yours: { answered: 0, all: 1 } });
  });

  it("keep a thread with who started it once that comment is deleted, and don't take no state for settled", () => {
    const deleted = (c: object) => ({ ...c, isDeleted: true });
    const [mine, anas] = said("me", "ana");
    const threads = [
      thread("active", [deleted(anas as object), mine]),
      thread("active", [deleted(mine as object), anas]),
      thread(undefined, [mine]),
    ];
    expect(commentCounts(threads, teammates)).toEqual({ open: 2, yours: { answered: 1, all: 2 } });
  });

  it("carry the words of your oldest comment without an answer", () => {
    const words = (id: string, content: string) => ({ commentType: "text", author: { id }, content });
    const answered = thread("active", [words("me", "Why a class?"), words("ana", "It has a socket.")]);
    const askedOn = thread("active", [words("me", "Is this safe?"), words("ana", "Yes."), words("me", "Offline too?")]);
    const later = thread("active", [words("me", "Rename this?")]);
    expect(commentCounts([answered, askedOn, later], teammates)).toMatchObject({
      yours: { answered: 1, all: 3, unanswered: "Offline too?" },
    });
    expect(commentCounts([answered], teammates)).toEqual({ open: 1, yours: { answered: 1, all: 1 } });
  });

  it("on your own pull request are what others started", () => {
    const threads = [thread("active", said("me")), thread("active", said("ana", "me")), thread("fixed", said("ana"))];
    expect(commentCounts(threads, { me: "me", author: { id: "me", name: "Sam" } })).toMatchObject({ open: 1 });
  });
});

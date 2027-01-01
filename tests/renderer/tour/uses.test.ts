import { describe, expect, it } from "vitest";
import { FEATURE_GROUPS } from "../../../src/renderer/tour/features/index.js";
import { isNoticed } from "../../../src/renderer/tour/marks.js";
import { USES } from "../../../src/renderer/tour/uses.js";

const features = FEATURE_GROUPS.flatMap((g) => g.features);

describe("how the Tour notices a feature", () => {
  it("names features that the list has", () => {
    const ids = features.map((f) => f.id);
    expect(Object.keys(USES).filter((id) => !ids.includes(id))).toEqual([]);
  });

  // A new feature needs its keys or controls in uses.ts. It belongs here only when using it leaves nothing to notice.
  it("leaves out only what just shows, and what is outside the window", () => {
    expect(features.filter((f) => !isNoticed(f)).map((f) => f.id)).toEqual([
      ...["two-sides", "tests-after-the-last-edit", "marks-itself-done", "work-left", "changed-since-you-looked"],
      ...["back-after-a-quit", "cloud-on-azure-devops", "iphone-app", "the-list-on-the-phone", "answer-on-the-phone"],
      ...["write-from-the-phone", "phone-notifications", "your-server-on-your-iphone", "empty-states"],
      ...["dock-menu", "answer-panel", "moonvane-in-a-terminal"],
    ]);
  });
});

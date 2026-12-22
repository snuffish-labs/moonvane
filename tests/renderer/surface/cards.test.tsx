// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { SurfaceRenderer } from "../../../src/renderer/surface/SurfaceRenderer.js";

afterEach(cleanup);

it("leads a disclosure's title with a chevron, but not in a mockup, which draws an app", () => {
  const { container } = render(
    <SurfaceRenderer
      dsl={`surface "d" title="D" wait=false {
        disclosure title="Why?" { text "Because." }
        frame { disclosure title="Advanced" { text "More." } }
      }`}
    />,
  );
  const summaries = [...container.querySelectorAll("summary")];
  expect(summaries.map((s) => [s.textContent, s.querySelectorAll("svg").length])).toEqual([
    ["Why?", 1],
    ["Advanced", 0],
  ]);
});

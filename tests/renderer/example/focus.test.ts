// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { pointAt } from "../../../src/renderer/example/focus.js";

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

it("draws the example's pointer without changing what wins for the rest", () => {
  document.head.innerHTML = `<style>
    .row, .row:hover { color: rgb(255, 0, 0); }
    .quiet { color: rgb(0, 0, 255); }
    .quiet:hover { color: rgb(0, 128, 0); }
  </style>`;
  document.body.innerHTML = '<p class="row quiet">One</p><p class="row quiet">Two</p>';
  const [one, two] = document.querySelectorAll(".row");
  if (!one || !two) throw new Error("no rows");
  const colours = () => [one, two].map((row) => getComputedStyle(row).color);
  pointAt(two);
  expect(colours()).toEqual(["rgb(0, 0, 255)", "rgb(0, 128, 0)"]);
  pointAt(null);
  expect(colours()).toEqual(["rgb(0, 0, 255)", "rgb(0, 0, 255)"]);
});

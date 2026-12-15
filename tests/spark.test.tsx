import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Spark } from "../src/ui/components/Spark.js";

const count = (html: string, cls: string) => html.split(`${cls}"`).length - 1 + (html.split(`${cls} `).length - 1);

describe("Spark", () => {
  it("is decorative without a label, and an image named by it with one", () => {
    expect(renderToStaticMarkup(<Spark />)).toContain('aria-hidden="true"');
    const named = renderToStaticMarkup(<Spark label="Working" />);
    expect(named).toContain('role="img"');
    expect(named).toContain("<title>Working</title>");
  });

  it("keeps the still star under Twinkle's four petals, so reduced motion can show it", () => {
    const html = renderToStaticMarkup(<Spark spinner="twinkle" />);
    expect(count(html, "kd-spark-petal")).toBe(4);
    expect(html).toContain("kd-spark-still");
  });

  it("draws petals only for Twinkle and rings only for Ripple", () => {
    expect(renderToStaticMarkup(<Spark spinner="orbit" />)).not.toContain("kd-spark-petal");
    expect(count(renderToStaticMarkup(<Spark spinner="ripple" />), "kd-spark-ring")).toBe(2);
    expect(renderToStaticMarkup(<Spark spinner="breathe" />)).not.toContain("kd-spark-ring");
  });
});

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Spark } from "../../src/ui/components/Spark.js";

const count = (html: string, cls: string) => html.split(`${cls}"`).length - 1 + (html.split(`${cls} `).length - 1);

describe("Spark", () => {
  it("is decorative without a label, and an image named by it with one", () => {
    expect(renderToStaticMarkup(<Spark />)).toContain('aria-hidden="true"');
    const named = renderToStaticMarkup(<Spark label="Working" />);
    expect(named).toContain('role="img"');
    expect(named).toContain("<title>Working</title>");
  });

  it("keeps the still Crescent Vane under Twinkle's four cardinal ticks, so reduced motion can show it", () => {
    const html = renderToStaticMarkup(<Spark spinner="twinkle" />);
    expect(count(html, "kd-spark-petal")).toBe(4);
    expect(html).toContain("kd-spark-still");
    expect(html).toContain("kd-spark-vane");
  });

  it("draws Moonlit Orbit's ring only for Orbit, ticks only for Twinkle, arc only for Arc and rings only for Ripple", () => {
    expect(count(renderToStaticMarkup(<Spark spinner="orbit" />), "kd-spark-orbit")).toBe(1);
    expect(renderToStaticMarkup(<Spark spinner="orbit" />)).not.toContain("kd-spark-petal");
    expect(renderToStaticMarkup(<Spark spinner="turn" />)).not.toContain("kd-spark-orbit");
    expect(renderToStaticMarkup(<Spark spinner="turn" />)).not.toContain("kd-spark-arc");
    expect(count(renderToStaticMarkup(<Spark spinner="arc" />), "kd-spark-arc")).toBe(1);
    expect(count(renderToStaticMarkup(<Spark spinner="ripple" />), "kd-spark-ring")).toBe(2);
    expect(renderToStaticMarkup(<Spark spinner="breathe" />)).not.toContain("kd-spark-ring");
  });

  it("carries every pickable spinner's parts when it follows the setting", () => {
    const html = renderToStaticMarkup(<Spark spinner="working" />);
    expect([count(html, "kd-spark-orbit"), count(html, "kd-spark-petal"), count(html, "kd-spark-arc")]).toEqual([
      1, 4, 1,
    ]);
  });

  it("draws its fuller small cut at 16px and below, omitting the sub-pixel pivot", () => {
    const small12 = renderToStaticMarkup(<Spark size={12} />);
    expect(small12).toContain('viewBox="0 0 16 16"');
    expect(small12).not.toContain("<circle");
    expect(renderToStaticMarkup(<Spark size={16} />)).toContain('viewBox="0 0 16 16"');
    const large = renderToStaticMarkup(<Spark size={24} />);
    expect(large).toContain('viewBox="0 0 100 100"');
    expect(large).toContain("<circle");
  });
});

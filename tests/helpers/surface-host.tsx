import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { type SurfaceHost, SurfaceHostContext } from "../../src/renderer/surface/host.js";

/** Renders `ui` in an app that answers what a surface asks of it; a call the test didn't give throws. */
export function renderInApp(ui: ReactNode, given: Partial<SurfaceHost> = {}) {
  const host: SurfaceHost = {
    saveTemplate: () => {
      throw new Error("The test gave no saveTemplate");
    },
    onDrawingEnded: () => {
      throw new Error("The test gave no onDrawingEnded");
    },
    ...given,
  };
  return render(ui, {
    wrapper: ({ children }) => <SurfaceHostContext value={host}>{children}</SurfaceHostContext>,
  });
}

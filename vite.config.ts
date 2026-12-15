import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Builds the component gallery (src/ui/gallery) to dist/gallery. The app's own renderer arrives in plan step 2.
export default defineConfig({
  root: "src/ui/gallery",
  base: "./",
  plugins: [react()],
  // Electron 45 runs Chromium 142. Targeting it keeps light-dark() as written instead of a polyfill.
  build: { outDir: "../../../dist/gallery", emptyOutDir: true, target: "chrome142", cssTarget: "chrome142" },
});

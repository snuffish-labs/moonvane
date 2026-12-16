import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Klådler's renderer (src/renderer) to dist/renderer, which main serves on app://kladler.
export default defineConfig({
  root: "src/renderer",
  base: "/",
  plugins: [react()],
  build: {
    outDir: "../../dist/renderer",
    emptyOutDir: true,
    // The main window's page, the Settings window's and the menu-bar panel's (plan M2), sharing chunks.
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, "src/renderer/index.html"),
        settings: resolve(import.meta.dirname, "src/renderer/settings.html"),
        panel: resolve(import.meta.dirname, "src/renderer/panel.html"),
      },
    },
    // The page's CSP allows scripts from 'self' only; keep everything in files.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    // Electron 45 runs Chromium 142. Targeting it keeps light-dark() as written instead of a polyfill.
    target: "chrome142",
    cssTarget: "chrome142",
  },
});

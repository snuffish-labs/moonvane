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
      // TanStack AI, under vc's session view, gets a chunk of its own so the window's main chunk stays under 500 kB
      // (PB5). React has its own too: otherwise TanStack's chunk takes React along, and Settings and the panel load it.
      output: {
        // Shiki and its grammars load only when code is first coloured (decisions 0024, 0029): their own folder, so the
        // bundle budget counts them apart from what the window loads.
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) =>
            /node_modules[\\/](@shikijs|oniguruma-to-es|regex)|src[\\/]renderer[\\/]review[\\/]highlight(-core|\.worker)/.test(
              id,
            ),
          )
            ? "assets/highlight/[name]-[hash].js"
            : "assets/[name]-[hash].js",
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
            { name: "tanstack-ai", test: /node_modules[\\/]@tanstack[\\/]ai/, priority: 1 },
          ],
        },
      },
    },
    // The page's CSP allows scripts from 'self' only; keep everything in files.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    // Electron 45 runs Chromium 142. Targeting it keeps light-dark() as written instead of a polyfill.
    target: "chrome142",
    cssTarget: "chrome142",
  },
  worker: {
    format: "es",
    rollupOptions: {
      output: {
        entryFileNames: "assets/highlight/[name]-[hash].js",
        chunkFileNames: "assets/highlight/[name]-[hash].js",
      },
    },
  },
});

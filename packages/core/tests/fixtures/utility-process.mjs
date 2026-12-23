// Runs a host from its TypeScript source as Electron's utilityProcess would: with a parent port on `process`, here over
// Node's own IPC channel. Load it with `--import`.
import { registerHooks } from "node:module";

registerHooks({
  resolve: (specifier, context, next) =>
    next(
      specifier.startsWith(".") && !context.parentURL?.includes("/node_modules/")
        ? specifier.replace(/\.js$/, ".ts")
        : specifier,
      context,
    ),
});

process.parentPort = {
  postMessage: (msg) => process.send(msg),
  on: (event, fn) => process.on(event, (data) => fn({ data })),
};

# Reference

Facts to look up, kept in step with the code they describe. Each page names its source and has a test that fails
when the two disagree.

- [IPC channels](ipc.md): every channel between MoonVane's pages and the main process, from `src/preload/preload.cts`.
- [Keyboard shortcuts](keys.md): every key the window answers to, from `src/renderer/shortcuts/shortcut-groups.ts`.
- [Features](features.md): every feature, where it is and its keys, as the Tour lists them, from `src/renderer/tour/features/`.
- [Settings](settings.md): every key in `settings.json`, its values and default, from `src/shared/settings.ts`.
- [Profile folder](profile.md): where MoonVane keeps its files, and each file main writes there, from `src/main/main.ts`.
- [Server command](server-command.md): every word of `moonvane --remote-control`, from `src/server/remote-control.ts`.
- [DSL surfaces](dsl-surfaces.md): every surface primitive, action verb, AG-UI event and reply entry, from `packages/dsl/src/schema.ts`.

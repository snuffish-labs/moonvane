// What a program that you start gets of MoonVane's own environment.

/** What only MoonVane, Electron, npm or a terminal around MoonVane reads. */
const NOT_THE_SHELLS =
  /^(?:(?:ELECTRON|MOONVANE|CHROME|npm)_.*|NODE|INIT_CWD|APPDIR|APPIMAGE|ARGV0|OWD|TMUX|TMUX_PANE|STY|WINDOW|WINDOWID|TERMCAP|COLUMNS|LINES)$/;

/** The environment of a shell: the one MoonVane was started in, without what the way it was started added. */
export function shellEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Record<string, string> {
  // `npm start` puts MoonVane's own tools first on the PATH, and an AppImage its own libraries.
  const isAdded = (folder: string) =>
    (env.npm_lifecycle_event !== undefined && /\/node_modules\/\.bin$|\/node-gyp-bin$/.test(folder)) ||
    (env.APPDIR !== undefined && folder.startsWith(env.APPDIR));
  const kept = Object.entries(env).flatMap(([name, value]) => {
    if (value === undefined || NOT_THE_SHELLS.test(name)) return [];
    if (!/^(?:PATH|LD_LIBRARY_PATH|XDG_DATA_DIRS|GSETTINGS_SCHEMA_DIR)$/.test(name)) return [[name, value]];
    const folders = value.split(":").filter((folder) => folder !== "" && !isAdded(folder));
    return folders.length > 0 ? [[name, folders.join(":")]] : [];
  });
  return {
    // An app opened from the Dock has no language, and a shell then takes every letter outside English apart.
    ...(platform === "darwin" && !env.LC_ALL && !env.LC_CTYPE && { LANG: "en_US.UTF-8" }),
    ...Object.fromEntries(kept),
    COLORTERM: "truecolor",
    TERM_PROGRAM: "MoonVane",
  };
}

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  archiveChange,
  changeOf,
  DEFAULT_SETTINGS,
  lookCss,
  readSettings,
  type TextSize,
  themeSource,
  writeSettings,
  zoomFactor,
} from "../../src/shared/settings.js";

const file = () => join(mkdtempSync(join(tmpdir(), "settings-")), "settings.json");

describe("MoonVane's settings", () => {
  it("are the defaults before anything is saved", async () => {
    expect(await readSettings(file())).toEqual(DEFAULT_SETTINGS);
  });

  it("reads a custom text size as its percent", async () => {
    const f = file();
    writeFileSync(f, '{"textSize":120}');
    expect((await readSettings(f)).textSize).toBe(120);
  });

  it("read back what was written, as JSON a person can read", async () => {
    const f = file();
    const saved = {
      ...DEFAULT_SETTINGS,
      theme: "latte" as const,
      textSize: "large" as const,
      dockIcon: "latte" as const,
      workingSpinner: "orbit" as const,
      reduceMotion: "on" as const,
      density: "compact" as const,
      codeFont: "system" as const,
      accent: "teal" as const,
      openAt: "needs-you" as const,
      dockBounce: "until-seen" as const,
      trustedFolders: { "/work/a": "ab12" },
      systemJump: false,
      usageWarning: null,
      undoWindow: 5 as const,
      archivedSessions: ["0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21"],
    };
    await writeSettings(f, saved);
    expect(readFileSync(f, "utf8")).toBe(
      '{\n  "theme": "latte",\n  "textSize": "large",\n  "dockIcon": "latte",\n  "workingSpinner": "orbit",\n  "reduceMotion": "on",\n  "density": "compact",\n  "codeFont": "system",\n  "accent": "teal",\n  "diffLayout": "unified",\n  "codeSize": 13,\n  "tabWidth": 8,\n  "openAt": "needs-you",\n  "dockBounce": "until-seen",\n  "trustedFolders": {\n    "/work/a": "ab12"\n  },\n  "neverRead": {},\n  "trackedRepositories": {},\n  "repoCheckouts": {},\n  "itemFolders": {},\n  "newWorktreeIn": [],\n  "team": null,\n  "sprintLooks": {},\n  "keptItems": {},\n  "serverAddress": null,\n  "systemJump": false,\n  "notifications": true,\n  "dockBadge": true,\n  "statusRing": true,\n  "countScreens": true,\n  "countComments": true,\n  "countMentions": true,\n  "countBuilds": true,\n  "finishNotices": false,\n  "wrapLines": true,\n  "readCode": true,\n  "readDiscussions": true,\n  "codeDrawings": false,\n  "followPulls": true,\n  "phone": false,\n  "phoneAwake": false,\n  "vimKeys": true,\n  "modeChip": true,\n  "listWrap": false,\n  "tourMarks": true,\n  "gitHub": false,\n  "claudeLogin": false,\n  "offerToSaveTemplate": true,\n  "templatesOnNewSession": true,\n  "queueOrder": "least-sure",\n  "sound": "off",\n  "quietHours": "off",\n  "usageWarning": null,\n  "undoWindow": 5,\n  "defaultProvider": "claude",\n  "phaseEnd": "auto",\n  "handoffAt": 60,\n  "coordinatorSessions": 3,\n  "coordinatorTurns": 40,\n  "coordinatorDollars": 30,\n  "coordinatorShare": 80,\n  "archivedSessions": [\n    "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21"\n  ],\n  "untoldTemplates": [],\n  "templatesTold": "chosen",\n  "templatesToldMost": 20,\n  "hintLetters": "home-row",\n  "leaveField": "esc",\n  "leaderPause": 400,\n  "hlPanes": "after-space"\n}\n',
    );
    expect(await readSettings(f)).toEqual(saved);
  });

  it("fill in the default for a setting the file doesn't have", async () => {
    const f = file();
    writeFileSync(f, "{}");
    expect(await readSettings(f)).toEqual(DEFAULT_SETTINGS);
  });

  it("refuse a file that isn't MoonVane's settings", async () => {
    const f = file();
    for (const [content, error] of [
      ["{", /JSON/],
      ["[]", /is not an object/],
      ['{"theme":"dracula"}', /must be one of system, mocha, latte/],
      ['{"dockBounce":"twice"}', /Dock bounce must be one of never, once, until-seen/],
      ['{"workingSpinner":"spin"}', /working spinner must be one of orbit, turn, twinkle, arc, still/],
      ['{"accent":"yellow"}', /Accent must be one of mauve, pink, blue, teal, green, peach, red/],
      ['{"codeFont":"fira"}', /Code font must be one of jetbrains-mono, system/],
      ['{"density":"cosy"}', /Density must be one of comfortable, compact/],
      ['{"reduceMotion":"off"}', /Reduce motion must be one of system, on/],
      ['{"dockIcon":"dark"}', /Dock icon must be one of auto, mocha, latte/],
      ['{"textSize":"huge"}', /text size must be one of small, default, large/],
      ['{"textSize":200}', /whole percent from 75 to 150/],
      ['{"openAt":"pulls"}', /Open at launch must be one of home, last, needs-you/],
      ['{"trustedFolders":{"/a":true}}', /"trustedFolders" is not a map of folder to fingerprint/],
      ['{"newWorktreeIn":"/work/web"}', /"newWorktreeIn" is not a list of folders/],
      ['{"untoldTemplates":{"late-orders.kdl":true}}', /"untoldTemplates" is not a list of files/],
      ['{"templatesTold":"some"}', /is told of must be one of all, chosen, none/],
      ['{"templatesToldMost":30}', /is told of must be one of 10, 20, 40/],
      ['{"trackedRepositories":{"501":42}}', /"trackedRepositories" is not a map of repository to its name/],
      ['{"itemFolders":{"shop/Payments":42}}', /"itemFolders" is not a map of project to folder/],
      ['{"keptItems":{"shop/7":42}}', /"keptItems" is not a map of work item to when it last changed/],
      ['{"repoCheckouts":{"shop/r1":42}}', /"repoCheckouts" is not a map of repository to checkout folder/],
      ['{"repoCheckouts":{"shop/r1":"   "}}', /"repoCheckouts" is not a map of repository to checkout folder/],
      ['{"usageWarning":75}', /usage warning must be off or one of 50, 80, 90%/],
      ['{"phaseEnd":"never"}', /At the end of a phase must be one of auto, ask, off/],
      ['{"handoffAt":80}', /Suggest a handoff at must be one of 50, 60, 70%/],
      ['{"coordinatorShare":95}', /The share of the 5-hour window must be one of 50, 60, 70, 80, 90%/],
      ['{"coordinatorTurns":0}', /Turns per session must be one of 20, 40, 60, 80, 100/],
      ['{"coordinatorDollars":1000}', /Dollars per day must be one of 10, 20, 30, 50, 100/],
      ['{"coordinatorSessions":12}', /Sessions at a time must be one of 1, 2, 3, 4, 5, 6/],
      ['{"systemJump":"yes"}', /"systemJump" is not true or false/],
      ['{"statusRing":0}', /"statusRing" is not true or false/],
      ['{"archivedSessions":"abc"}', /"archivedSessions" is not a list of session ids/],
      ['{"hintLetters":"dvorak"}', /Hint letters must be one of home-row, alphabet/],
      ['{"leaveField":"kj"}', /Leave a text field must be one of esc, jk, jj, ctrl-\[/],
      ['{"hlPanes":"never"}', /h and l between panes must be one of after-space, always/],
      ['{"leaderPause":300}', /Show what comes next after must be one of 0, 200, 400 ms/],
      ['{"vimKeys":"no"}', /"vimKeys" is not true or false/],
    ] as const) {
      writeFileSync(f, content);
      await expect(readSettings(f)).rejects.toThrow(error);
    }
  });

  it("steps the zoom by 10 points from any size, names a size that has one, and stops at both ends", () => {
    const from = (textSize: TextSize, zoom: string) =>
      changeOf("zoom", zoom, { ...DEFAULT_SETTINGS, textSize }).textSize;
    expect(from("default", "out")).toBe("small");
    expect(from("small", "out")).toBe(80);
    expect(from(80, "out")).toBe(75);
    expect(from(75, "out")).toBe(75);
    expect(from("small", "in")).toBe("default");
    expect(from("large", "in")).toBe(125);
    expect(from(145, "in")).toBe(150);
    expect(from(150, "in")).toBe(150);
    expect(from(75, "reset")).toBe("default");
    expect(() => from("default", "more")).toThrow(/Zoom must be one of in, out, reset/);
  });

  it("tells the page its zoom, for what keeps its size on screen, and nothing at 100%", () => {
    expect(lookCss({ ...DEFAULT_SETTINGS, textSize: 75 })).toBe("html:root { --zoom: 0.75; }");
    expect(lookCss(DEFAULT_SETTINGS)).toBeNull();
  });

  it("takes a server's address as one word, and none that SSH would take for an option", () => {
    const now = { ...DEFAULT_SETTINGS };
    expect(changeOf("serverAddress", "sam@north.example.com", now)).toEqual({ serverAddress: "sam@north.example.com" });
    expect(changeOf("serverAddress", null, now)).toEqual({ serverAddress: null });
    for (const bad of ["", "-oProxyCommand=sh", "sam@north uptime", 7])
      expect(() => changeOf("serverAddress", bad, now)).toThrow("A server's address is one word");
  });

  it("check a change from the Settings window", () => {
    const now = { ...DEFAULT_SETTINGS, trustedFolders: { "/work/a": "ab", "/work/b": "cd" } };
    expect(changeOf("theme", "mocha", now)).toEqual({ theme: "mocha" });
    expect(() => changeOf("theme", "dark", now)).toThrow(/must be one of/);
    expect(changeOf("textSize", "small", now)).toEqual({ textSize: "small" });
    expect(changeOf("dockIcon", "mocha", now)).toEqual({ dockIcon: "mocha" });
    expect(changeOf("workingSpinner", "still", now)).toEqual({ workingSpinner: "still" });
    expect(changeOf("accent", "blue", now)).toEqual({ accent: "blue" });
    expect(changeOf("codeFont", "system", now)).toEqual({ codeFont: "system" });
    expect(changeOf("density", "compact", now)).toEqual({ density: "compact" });
    expect(changeOf("reduceMotion", "on", now)).toEqual({ reduceMotion: "on" });
    expect(changeOf("dockBounce", "never", now)).toEqual({ dockBounce: "never" });
    expect(() => changeOf("dockBounce", "always", now)).toThrow(/Dock bounce must be one of/);
    expect(changeOf("openAt", "home", now)).toEqual({ openAt: "home" });
    expect(() => changeOf("openAt", "history", now)).toThrow(/Open at launch must be one of/);
    expect(() => changeOf("textSize", "1.2", now)).toThrow(/text size must be one of/);
    // Custom: a whole percent in range, as the Settings box sends its digits.
    expect(changeOf("textSize", "120", now)).toEqual({ textSize: 120 });
    expect(() => changeOf("textSize", "74", now)).toThrow(/whole percent from 75 to 150/);
    expect(() => changeOf("textSize", "151", now)).toThrow(/whole percent from 75 to 150/);
    expect(zoomFactor(120)).toBe(1.2);
    expect(zoomFactor("large")).toBe(1.15);
    expect(changeOf("usageWarning", "90", now)).toEqual({ usageWarning: 90 });
    expect(changeOf("usageWarning", "off", now)).toEqual({ usageWarning: null });
    expect(changeOf("undoWindow", "15", now)).toEqual({ undoWindow: 15 });
    expect(changeOf("queueOrder", "oldest", now)).toEqual({ queueOrder: "oldest" });
    expect(changeOf("templatesTold", "none", now)).toEqual({ templatesTold: "none" });
    expect(() => changeOf("templatesTold", "some", now)).toThrow(/is told of must be one of all, chosen, none/);
    expect(changeOf("templatesToldMost", "40", now)).toEqual({ templatesToldMost: 40 });
    expect(() => changeOf("templatesToldMost", "30", now)).toThrow(/is told of must be one of 10, 20, 40/);
    expect(changeOf("offerToSaveTemplate", "off", now)).toEqual({ offerToSaveTemplate: false });
    expect(changeOf("templatesOnNewSession", "off", now)).toEqual({ templatesOnNewSession: false });
    expect(changeOf("phaseEnd", "ask", now)).toEqual({ phaseEnd: "ask" });
    expect(() => changeOf("phaseEnd", "always", now)).toThrow(/At the end of a phase must be one of auto, ask, off/);
    expect(changeOf("handoffAt", "70", now)).toEqual({ handoffAt: 70 });
    expect(() => changeOf("handoffAt", "65", now)).toThrow(/Suggest a handoff at must be one of 50, 60, 70%/);
    expect(changeOf("coordinatorSessions", "4", now)).toEqual({ coordinatorSessions: 4 });
    expect(changeOf("coordinatorShare", "70", now)).toEqual({ coordinatorShare: 70 });
    expect(changeOf("coordinatorTurns", "60", now)).toEqual({ coordinatorTurns: 60 });
    expect(() => changeOf("coordinatorTurns", "41", now)).toThrow(/Turns per session must be one of 20, 40/);
    expect(changeOf("coordinatorDollars", "50", now)).toEqual({ coordinatorDollars: 50 });
    expect(() => changeOf("coordinatorDollars", "31", now)).toThrow(/Dollars per day must be one of 10, 20/);
    expect(() => changeOf("coordinatorShare", "75", now)).toThrow(/must be one of 50, 60, 70, 80, 90%/);
    expect(() => changeOf("coordinatorSessions", "0", now)).toThrow(/Sessions at a time must be one of 1, 2, 3, 4/);
    expect(changeOf("sound", "chime", now)).toEqual({ sound: "chime" });
    expect(changeOf("quietHours", "22:00-08:00", now)).toEqual({ quietHours: "22:00-08:00" });
    expect(() => changeOf("quietHours", "20:00-06:00", now)).toThrow(/Quiet hours must be one of/);
    expect(changeOf("countScreens", "off", now)).toEqual({ countScreens: false });
    expect(changeOf("undoWindow", "off", now)).toEqual({ undoWindow: 0 });
    expect(() => changeOf("undoWindow", "3", now)).toThrow(/undo window must be one of 0, 5, 8, 15/);
    expect(() => changeOf("usageWarning", "75", now)).toThrow(/usage warning must be off or one of/);
    expect(changeOf("systemJump", "off", now)).toEqual({ systemJump: false });
    expect(changeOf("systemJump", "on", now)).toEqual({ systemJump: true });
    expect(() => changeOf("systemJump", false, now)).toThrow("systemJump must be on or off, not false");
    expect(changeOf("notifications", "off", now)).toEqual({ notifications: false });
    expect(changeOf("dockBadge", "off", now)).toEqual({ dockBadge: false });
    expect(changeOf("statusRing", "on", now)).toEqual({ statusRing: true });
    expect(changeOf("vimKeys", "off", now)).toEqual({ vimKeys: false });
    expect(changeOf("modeChip", "off", now)).toEqual({ modeChip: false });
    expect(changeOf("listWrap", "on", now)).toEqual({ listWrap: true });
    expect(changeOf("hintLetters", "alphabet", now)).toEqual({ hintLetters: "alphabet" });
    expect(() => changeOf("hintLetters", "qwerty", now)).toThrow(/Hint letters must be one of/);
    expect(changeOf("leaveField", "jk", now)).toEqual({ leaveField: "jk" });
    expect(changeOf("leaderPause", "off", now)).toEqual({ leaderPause: 0 });
    expect(changeOf("leaderPause", "200", now)).toEqual({ leaderPause: 200 });
    expect(changeOf("hlPanes", "always", now)).toEqual({ hlPanes: "always" });
    expect(() => changeOf("__proto__", "x", now)).toThrow('There is no setting "__proto__"');
    // Only a trust card adds a trusted folder; the window can only forget one.
    expect(() => changeOf("trustedFolders", {}, now)).toThrow('There is no setting "trustedFolders"');
    expect(() => changeOf("repoCheckouts", {}, now)).toThrow('There is no setting "repoCheckouts"');
    expect(changeOf("forgetFolder", "/work/a", now)).toEqual({ trustedFolders: { "/work/b": "cd" } });
    expect(() => changeOf("forgetFolder", "/work/c", now)).toThrow("/work/c is not a remembered folder");
    expect(changeOf("readAgain", "shop/r1", { ...now, neverRead: { "shop/r1": "api", "shop/r2": "web" } })).toEqual({
      neverRead: { "shop/r2": "web" },
    });
    expect(() => changeOf("readAgain", "shop/r9", now)).toThrow("shop/r9 is not opted out");
    const trackedRepositories = { "501": "harbor/web" };
    expect(changeOf("track", { id: "502", name: "harbor/api" }, { ...now, trackedRepositories })).toEqual({
      trackedRepositories: { "501": "harbor/web", "502": "harbor/api" },
    });
    expect(() => changeOf("track", { id: "__proto__", name: "harbor/api" }, now)).toThrow("needs its id and its name");
    expect(changeOf("stopTracking", "501", { ...now, trackedRepositories })).toEqual({ trackedRepositories: {} });
    expect(() => changeOf("stopTracking", "502", now)).toThrow("502 is not a repository you track");
    expect(
      changeOf("clearRepoCheckout", "shop/r1", {
        ...now,
        repoCheckouts: { "shop/r1": "/work/api", "shop/r2": "/work/web" },
      }),
    ).toEqual({
      repoCheckouts: { "shop/r2": "/work/web" },
    });
    const team = { organization: "shop", projectId: "p1", project: "Payments", id: "t1", name: "Web" };
    expect(changeOf("team", { ...team, yours: null }, now)).toEqual({ team });
    expect(() => changeOf("team", { ...team, id: 7 }, now)).toThrow("A team must have");
    const before = { group: "person", mine: true, done: false, bugsOnly: false } as const;
    const look = { ...before, mode: "board", boardGroup: "nothing" } as const;
    const sprintLooks = { "shop/t2": look };
    expect(changeOf("sprintLook", { team: "shop/t1", look }, { ...now, sprintLooks })).toEqual({
      sprintLooks: { "shop/t1": look, "shop/t2": look },
    });
    // One from before the board came.
    expect(changeOf("sprintLook", { team: "shop/t1", look: before }, now)).toEqual({
      sprintLooks: { "shop/t1": { ...before, mode: "items", boardGroup: "item" } },
    });
    expect(() => changeOf("sprintLook", { team: "shop/t1", look: { ...look, mode: "map" } }, now)).toThrow(
      "How a sprint shows must have",
    );
    expect(() => changeOf("sprintLook", { team: "shop/t1", look: { ...look, group: "size" } }, now)).toThrow(
      "How a sprint shows must have",
    );
    const keptItems = { "shop/7": "2026-09-01", "shop/8": "2026-08-01" };
    expect(changeOf("keepItem", { organization: "shop", id: 7, changed: "2026-10-01" }, { ...now, keptItems })).toEqual(
      { keptItems: { "shop/7": "2026-10-01", "shop/8": "2026-08-01" } },
    );
    expect(() => changeOf("keepItem", { organization: "shop", id: 7 }, now)).toThrow("Keeping a work item needs");
    expect(() => changeOf("clearRepoCheckout", "shop/r9", now)).toThrow("shop/r9 has no local checkout");
    expect(() => changeOf("clearRepoCheckout", "toString", now)).toThrow("toString has no local checkout");
  });

  it("archive a past session once, and restore it", () => {
    const now = { ...DEFAULT_SETTINGS, archivedSessions: ["a"] };
    expect(archiveChange("b", true, now)).toEqual({ archivedSessions: ["a", "b"] });
    expect(archiveChange("a", true, now)).toEqual({ archivedSessions: ["a"] });
    expect(archiveChange("a", false, now)).toEqual({ archivedSessions: [] });
    // The Settings window can't touch the list; only History archives.
    expect(() => changeOf("archivedSessions", [], now)).toThrow('There is no setting "archivedSessions"');
  });

  it("pin Electron's colour scheme for Mocha and Latte, and follow the system otherwise", () => {
    expect([themeSource("system"), themeSource("mocha"), themeSource("latte")]).toEqual(["system", "dark", "light"]);
  });
});

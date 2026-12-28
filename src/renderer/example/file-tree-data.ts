import type { InboxPull, PullThread, Seen } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { BridgeData } from "./bridge.js";
import { allocator } from "./diff-data.js";

/** The FT boards' example: 50 made-up files, as `status added removed chapter path`, in git's order. */
const FILES = `
M 16 16 4 README.md
M 3 0 4 docs/CHANGELOG.md
M 6 7 4 docs/cold-chain.md
M 12 14 1 server/src/Orchard.Api/Common/Clock.cs
A 161 0 1 server/src/Orchard.Api/Common/ColdChainImpact.cs
M 148 39 1 server/src/Orchard.Api/Common/PalletLabel.cs
M 11 0 1 server/src/Orchard.Api/Common/PalletLabelV2.cs
M 12 1 1 server/src/Orchard.Api/Common/RoomCapacity.cs
M 24 17 1 server/src/Orchard.Api/Common/RoomCapacityV2.cs
D 0 178 2 server/src/Orchard.Api/Features/Dashboard/DashboardTotals.cs
D 0 168 2 server/src/Orchard.Api/Features/Dashboard/ListDashboardShipmentsEndpoint.cs
M 8 1 2 server/src/Orchard.Api/Features/Harvests/GetHarvestParametersUpdateDataEndpoint.cs
M 29 27 2 server/src/Orchard.Api/Features/Harvests/HarvestMapper.cs
M 4 1 2 server/src/Orchard.Api/Features/Harvests/ListHarvestsEndpoint.cs
M 22 4 2 server/src/Orchard.Api/Features/Harvests/UpdateHarvestParametersEndpoint.cs
M 12 9 2 server/src/Orchard.Api/Features/MatchingShipments/Attention/MatchingShipmentAttentionResolver.cs
M 7 3 2 server/src/Orchard.Api/Features/MatchingShipments/List/ListMatchingShipmentsEndpoint.cs
M 5 0 2 server/src/Orchard.Api/Features/MatchingShipments/List/MatchingShipmentRow.cs
M 5 8 1 server/src/Orchard.Api/Features/Operations/Shelving/CrateValueDomainRules.cs
M 5 2 2 server/src/Orchard.Api/Features/Operations/Shelving/ShelfPlanner.cs
M 6 4 2 server/src/Orchard.Api/Features/PalletTemplates/Create/CreatePalletTemplateEndpoint.cs
M 7 0 2 server/src/Orchard.Api/Features/PalletTemplates/Create/CreatePalletTemplateValidator.cs
M 19 4 2 server/src/Orchard.Api/Features/PalletTemplates/Subareas/CrateTemplateRemovalDependencyChecker.cs
M 10 0 2 server/src/Orchard.Api/Features/PalletTemplates/Subareas/GetPalletTemplateSubareaUpdateDataEndpoint.cs
M 143 31 2 server/src/Orchard.Api/Features/PalletTemplates/Subareas/UpdatePalletTemplateSubareaEndpoint.cs
M 15 16 1 server/src/Orchard.Cli/Commands/ColdStoreScan/ColdStoreScanCommand.cs
M 6 4 1 server/src/Orchard.Cli/Commands/ColdStoreScan/ColdStoreScanner.cs
A 804 0 - server/src/Orchard.Data/Migrations/AddRoomCapacity.Designer.cs
M 2 2 1 server/src/Orchard.Domain/Harvest/AllocationResult.cs
M 2 7 1 server/src/Orchard.Domain/Harvest/CrateAllocator.cs
D 0 200 1 server/src/Orchard.Domain/Harvest/FruitKind.cs
M 419 40 1 server/src/Orchard.Domain/Harvest/Harvest.cs
M 16 12 1 server/src/Orchard.Domain/Rooms/CoolRoom.cs
D 0 32 1 server/src/Orchard.Domain/Rooms/RoomFullException.cs
R 3 3 1 server/src/Orchard.Domain/Rooms/RoomRegistry.cs
M 8 1 4 server/tests/Orchard.Api.Tests/Features/Harvests/ListHarvestsEndpointTests.cs
M 49 40 4 server/tests/Orchard.Api.Tests/Features/Harvests/UpdateHarvestParametersEndpointTests.cs
A 3 0 1 server/tests/Orchard.Domain.Tests/Harvest/AllocationResultTests.cs
M 4 7 1 server/tests/Orchard.Domain.Tests/Harvest/CrateAllocatorTests.cs
M 412 388 - web/package-lock.json
M 47 12 3 web/src/features/harvests/HarvestRow.tsx
D 0 105 3 web/src/features/harvests/HarvestTable.tsx
M 15 0 3 web/src/features/harvests/harvest-columns.tsx
M 12 10 3 web/src/features/harvests/useHarvests.tsx
M 330 17 3 web/src/features/rooms/components/RoomCard.tsx
A 5 0 3 web/src/features/rooms/components/RoomGauge.tsx
D 0 48 3 web/src/features/rooms/components/TemperatureBadge.tsx
A 4 0 3 web/src/lib/api-client.ts
M 2 4 3 web/src/lib/dates.ts
M 31 5 3 web/src/lib/format-weight.ts
`;
const CHAPTERS = [
  {
    title: "Rooms know their space",
    story: "A cool room now counts the crates it holds, so a full one can be passed over instead of waited for.",
    note: "Check that space is counted in crates, not pallets, and that a room at its limit is never offered.",
    minutes: 6,
  },
  {
    title: "Harvests book a room",
    story: "Booking a harvest asks for the coldest room with space, one pallet at a time.",
    note: "Check that a harvest that doesn't fit comes back partial with a reason, and that soft fruit is kept below 2 °C.",
    minutes: 9,
  },
  {
    title: "The room screens",
    story: "The room cards show how full each room is, and the temperature badge is gone.",
    note: "Check that a full room reads as full without colour alone.",
    minutes: 4,
  },
  {
    title: "Tests and docs",
    story: "Cases for the allocator and the endpoints, and the cold-chain page with the new rule.",
    note: "Check that the partial booking has a test.",
    minutes: 0,
  },
];
/** The files the boards show as viewed, and the ones Claude suggests a comment on. */
export const VIEWED = ["HarvestMapper.cs", "RoomRegistry.cs", "HarvestRow.tsx", "dates.ts"];
const COMMENTED = ["UpdateHarvestParametersEndpoint.cs", "Harvest.cs", "RoomCard.tsx"];
/** The files that changed after they were viewed. */
export const CHANGED = ["UpdatePalletTemplateSubareaEndpoint.cs", "ColdStoreScanner.cs"];
/** How many comments are on a file: drafts of yours, and in a pull request open threads. */
const DRAFTED = {
  "DashboardTotals.cs": 1,
  "UpdateHarvestParametersEndpoint.cs": 1,
  "CreatePalletTemplateValidator.cs": 1,
};
const DISCUSSED = { "AllocationResult.cs": 1, "TemperatureBadge.tsx": 2 };
/** The five files of board FT-states, which between them are in every state a row has. */
const STATES = [
  "ColdChainImpact.cs",
  "UpdateHarvestParametersEndpoint.cs",
  "UpdatePalletTemplateSubareaEndpoint.cs",
  "RoomRegistry.cs",
  "TemperatureBadge.tsx",
];

const STATUS = { A: "added", D: "deleted", M: "modified", R: "renamed" } as const;
const listed = FILES.trim()
  .split("\n")
  .map((row) => {
    const [status = "M", added, removed, chapter, path = ""] = row.split(" ");
    return {
      status: STATUS[status as keyof typeof STATUS],
      added: Number(added),
      removed: Number(removed),
      chapter,
      path,
    };
  });

/** A file's changes: as many of its lines as the counts say, up to twelve a side, over the first line of a class. */
const files: FileDiff[] = listed.map(({ status, added, removed, path }): FileDiff => {
  const dels = Math.min(removed, 12);
  const adds = Math.min(added, 12);
  const text = (n: number) => `    booked.Add(await room.BookAsync(pallet[${n}], ct));`;
  return {
    path,
    ...(status === "renamed" ? { oldPath: path.replace("RoomRegistry", "RoomDirectory") } : {}),
    status,
    binary: false,
    added,
    removed,
    blob: `blob-${path}`,
    hunks: [
      {
        oldStart: 1,
        oldLines: dels,
        newStart: 1,
        newLines: adds,
        section: "",
        lines: [
          ...Array.from({ length: dels }, (_, i) => ({ kind: "del" as const, text: text(i + 1), old: i + 1 })),
          ...Array.from({ length: adds }, (_, i) => ({ kind: "add" as const, text: text(i + 21), new: i + 1 })),
        ],
      },
    ],
  };
});

const base = allocator.inbox.state === "synced" ? allocator.inbox.pulls[0] : undefined;
if (!base) throw new Error("The diff's example has no pull request");
const pull: InboxPull = {
  ...base,
  stats: { files: files.length, added: 1648, removed: 1099 },
  firstRead: {
    state: "read",
    read: {
      summary: "Books a cool room for each pallet.",
      order: listed
        .filter((f) => f.chapter !== "-")
        .map((f) => ({ path: f.path, why: "Follows from the files above it in this chapter." })),
      comments: listed
        .filter((f) => COMMENTED.some((name) => f.path.endsWith(`/${name}`)))
        .map((f) => ({ path: f.path, line: 1, text: "Is this counted in crates or pallets?" })),
      signals: { minutes: 19, likelyBugs: 0, testsAdded: true },
      chapters: CHAPTERS.map((c, i) => ({
        ...c,
        paths: listed.filter((f) => f.chapter === String(i + 1)).map((f) => f.path),
      })),
      walk: null,
    },
  },
};

const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** A comment on the first line of its file for each that `counts` gives the file. */
const commentsOn = (counts: Record<string, number>) =>
  files.flatMap(({ path, status }) =>
    Array.from({ length: counts[nameOf(path)] ?? 0 }, () => ({
      path,
      line: 1,
      removed: status === "deleted",
      text: "Is this counted in crates or pallets?",
    })),
  );
/** What the page's storage holds: a session has no threads, so there every comment is a draft. */
export const DRAFTS = {
  "kladler.reviewDrafts": { "1": commentsOn({ ...DRAFTED, ...DISCUSSED }) },
  "kladler.pullDrafts": {
    [`${pull.organization}/${pull.repositoryId}/${pull.id}`]: commentsOn(DRAFTED).map((d) => ({
      ...d,
      head: pull.head,
    })),
  },
};
const threads: PullThread[] = commentsOn(DISCUSSED).map(({ text, ...at }, id) => ({
  ...at,
  id,
  status: "active",
  comments: [{ id, author: "Anna L.", text, published: "2026-12-22T10:00:00Z" }],
  iteration: null,
}));

/** The boards' files as a pull request's, and as what a session changed. */
export const orchard: BridgeData = {
  ...allocator,
  sessions: [
    {
      id: "1",
      title: "Book a cool room per pallet",
      cwd: "/Users/me/orchard",
      state: "running",
      startedAt: Date.now(),
    },
  ],
  inbox: { state: "synced", at: new Date().toISOString(), pulls: [pull], failures: [], error: null },
  diffs: files,
  pullDiffs: files,
  threads,
};

const inStates = files.filter((f) => STATES.includes(nameOf(f.path)));
/** Names the boards have none of: a space where it is cut, and a renamed file that leaves its old name no room. */
export const SPACED = "docs/My long design notes.md";
const [one] = inStates;
if (!one) throw new Error("FT-states has no files");
const long = "server/src/UpdatePalletTemplateSubareaEndpoint.cs";
const named: FileDiff[] = [
  { ...one, path: SPACED, status: "modified" },
  { ...one, path: long, oldPath: "server/src/OldSubarea.cs", status: "renamed" },
  one,
];
export const names: BridgeData = { ...orchard, diffs: named };
export const states: BridgeData = { ...orchard, diffs: inStates, pullDiffs: inStates };

/** The pull request with Claude's read of it in another state (boards FT-missed and FT-reading). */
const readAs = (firstRead: InboxPull["firstRead"]): BridgeData => ({
  ...orchard,
  inbox: {
    state: "synced",
    at: new Date().toISOString(),
    pulls: [{ ...pull, firstRead }],
    failures: [],
    error: null,
  },
});
const read = pull.firstRead?.state === "read" ? pull.firstRead.read : undefined;
if (!read?.chapters) throw new Error("The boards' pull request has no chapters");
const { order, chapters } = read;
/** What Claude saw of each file to read: none of the third chapter, 16 by their changes alone and one in part. */
const seen = Object.fromEntries(
  listed
    .filter((f) => f.chapter !== "-")
    .map((f, i): [string, Seen] => {
      if (f.chapter === "3") return [f.path, { changes: "none", file: "none" }];
      if (f.path.endsWith("/ColdChainImpact.cs")) return [f.path, { changes: "some", file: "part", left: 40 }];
      return [f.path, { changes: "all", file: i % 5 < 2 ? "none" : "whole" }];
    }),
);
// The third chapter is the one Claude hasn't read, so it has no suggestion there.
const comments = read.comments.filter((c) => !c.path.startsWith("web/"));
export const missed = readAs({
  state: "read",
  read: {
    ...read,
    comments,
    missed: [{ chapter: 2, why: "it took longer than 10 minutes" }],
    seen,
  },
});
export const reading = readAs({
  state: "reading",
  so: { order, chapters, comments, seen, at: ["read", "read", "reading", "in line"] },
});

/**
 * The boards' files in each of five folders, a list ten times as tall as its box. A line of each is enough: the diffs
 * beside the list are most of the time a test with it takes.
 */
const repeated = [0, 1, 2, 3, 4].flatMap((area) =>
  files.map((f) => ({
    ...f,
    path: `area-${area}/${f.path}`,
    hunks: f.hunks.slice(0, 1).map((h) => ({ ...h, lines: h.lines.slice(0, 1) })),
  })),
);
export const tall: BridgeData = { ...orchard, diffs: repeated, pullDiffs: repeated };

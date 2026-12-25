import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import type { BridgeData } from "./bridge.js";

/** The DX boards' example: a made-up pull request that changes one C# file. */
export const PATH = "src/Orchard.Api/Harvest/CrateAllocator.cs";
export const DRAFT = "Does the token reach the registry's query, or only the wait before it?";

const NEW = `using System.Collections.Immutable;
using Orchard.Api.Storage;

namespace Orchard.Api.Harvest;

public sealed class CrateAllocator
{
    private const int MaxCratesPerPallet = 48;
    private readonly ICoolRoomRegistry _rooms;
    private readonly ILogger<CrateAllocator> _log;

    public CrateAllocator(ICoolRoomRegistry rooms, ILogger<CrateAllocator> log)
    {
        _rooms = rooms;
        _log = log;
    }

    /// <summary>
    /// Soft fruit goes to the coldest room that still has space, so it
    /// never waits on the dock for more than a few minutes.
    /// </summary>
    private static readonly FruitKind[] SoftFruit = [FruitKind.Raspberry, FruitKind.Plum];

    /// <summary>
    /// Splits a harvest into pallets and books a cool room for each one. A room
    /// that is full is skipped (<c>RoomFullException</c>), not waited for.
    /// </summary>
    public async Task<AllocationResult> AllocateAsync(
        Harvest harvest,
        CancellationToken ct)
    {
        var pallets = harvest.Crates.Chunk(MaxCratesPerPallet).ToImmutableArray();
        var booked = new List<Booking>(pallets.Length);

        foreach (var pallet in pallets)
        {
            var room = await _rooms.ColdestWithSpaceAsync(pallet.Length, ct);
            if (room is null)
            {
                _log.LogWarning("No room for {Count} crates of {Kind}", pallet.Length, harvest.Kind);
                return AllocationResult.Partial(booked, reason: "cool rooms are full");
            }

            // Soft fruit bruises when it warms up, so it is kept colder.
            var limit = SoftFruit.Contains(harvest.Kind) ? 2.0m : 4.5m;
            booked.Add(await room.BookAsync(pallet, keepBelow: limit, ct));
        }

        return AllocationResult.Complete(booked);
    }
}`.split("\n");

const context = (from: number, to: number, shift: number): Line[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    kind: "context",
    text: NEW[from + i - 1] ?? "",
    old: from + i - shift,
    new: from + i,
  }));
const added = (from: number, to: number): Line[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ kind: "add", text: NEW[from + i - 1] ?? "", new: from + i }));
const removed = (old: number, text: string): Line => ({ kind: "del", text, old });

const lines: Line[] = [
  ...context(15, 17, 0),
  ...added(18, 27),
  removed(18, "    public async Task<AllocationResult> AllocateAsync(Harvest harvest)"),
  ...added(28, 30),
  ...context(31, 31, 12),
  removed(20, "        var pallets = harvest.Crates.Chunk(40).ToImmutableArray();"),
  ...added(32, 32),
  ...context(33, 36, 12),
  removed(25, "            var room = await _rooms.ColdestWithSpaceAsync(pallet.Length);"),
  ...added(37, 37),
  ...context(38, 43, 12),
  removed(32, "            booked.Add(await room.BookAsync(pallet));"),
  ...added(44, 46),
  ...context(47, 51, 14),
];
const files: FileDiff[] = [
  {
    path: PATH,
    status: "modified",
    binary: false,
    added: 19,
    removed: 4,
    blob: "blob-allocator",
    hunks: [
      {
        oldStart: 15,
        oldLines: lines.filter((l) => l.kind !== "add").length,
        newStart: 15,
        newLines: lines.filter((l) => l.kind !== "del").length,
        section: "",
        lines,
      },
    ],
  },
];
const pull: InboxPull = {
  id: 2104,
  title: "Book a cool room per pallet",
  organization: "contoso",
  project: "orchard",
  projectId: "p-orchard",
  repository: "orchard-api",
  repositoryId: "r-orchard",
  author: { id: "anna", name: "Anna L." },
  created: new Date().toISOString(),
  draft: false,
  source: "feature/cool-rooms",
  target: "main",
  head: "abc123",
  conflicts: false,
  reviewers: [{ id: "me", name: "You", vote: 0, required: false }],
  stats: { files: 1, added: 19, removed: 4 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  url: "https://dev.azure.com/contoso/orchard/_git/orchard-api/pullrequest/2104",
  me: "me",
  askedAs: "me",
  group: "waiting",
  toWorkThrough: null,
  firstRead: {
    state: "read",
    read: {
      summary: "Books a cool room for each pallet.",
      order: [],
      comments: [
        {
          path: PATH,
          line: 41,
          text: "A partial result drops the rooms already booked for this harvest. Should they be released, or does the caller keep them?",
        },
      ],
      signals: { minutes: 5, likelyBugs: 0, testsAdded: false },
      chapters: null,
      walk: null,
    },
  },
};

export const allocator: BridgeData = {
  past: [],
  sessions: [],
  waiting: [],
  inbox: { state: "synced", at: new Date().toISOString(), pulls: [pull], failures: [], error: null },
  diffs: [],
  pullDiffs: files,
  pullLines: NEW,
  threads: [],
};

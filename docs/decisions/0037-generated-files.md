# 0037. Generated files fold out of a review and leave its viewed count

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

A review lists every changed file and counts each one in "n of m viewed". In !19470, two EF migrations and
`PriisDbContextModelSnapshot.cs` held thousands of lines that nobody reads line by line, yet they sat among the real
files and counted toward the total. Only the 1,000-row *Large diff* fold helped, and a small lock file or migration
passed under it. The proposal *PR review, IDE-grade* (2026-12-21) asked for a folded group of generated files at the
end of the list (plan RX4, issue [#740](https://github.com/snuffish/kladler/issues/740)).

## Decision

- **What counts as generated.** A file is generated when the repository's `.gitattributes` set `linguist-generated`
  on it, as GitHub's linguist reads them. Where they unset it (`-linguist-generated`, or `=false`), the file is not
  generated. Where they say nothing, short path rules decide: EF's `Migrations/<14-digit time>_*.cs` and
  `*ModelSnapshot.cs`, `*.Designer.cs`, `*.g.cs`, and the lock files `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`
  and `packages.lock.json`. The rules are in `src/renderer/review/generated.ts`.
- **Where the attributes come from.** Git reads them (`withGenerated` in `packages/core/src/diff.ts`, with
  `git check-attr`), so nested `.gitattributes` files count too. A session's review reads them in the session's
  folder. A teammate's pull request reads them in Klådler's worktree of it ([decision 0012](0012-pr-clones.md)) when a
  read has made one; until then the path rules decide alone. The diff itself needs no checkout, so it doesn't wait for
  one, and the worktree holds the push Claude last read.
- **Folded, at the end.** Both reviews list the generated files last, in one folded *Generated · n files · n lines*
  group, and each one's diff starts folded behind a quiet Show, as a large diff does.
- **Out of the count.** "n of m viewed" counts only the files to read, so it says how much reading is left. You can
  still mark a generated file viewed, and it folds as any viewed file does.

## Consequences

- A pull request of 30 files where 3 are migrations reads "0 of 27 viewed", and the count reaches the end when the
  reading is done.
- A file the rules miss, such as a generator's output in a folder of its own, counts as a file to read until the
  repository marks it `linguist-generated`. A file the rules catch wrongly comes back with `-linguist-generated`.
- A pull request's attributes can lag a push: a `.gitattributes` change shows once Claude has read that push, and not
  at all where Claude reads no code. The path rules work everywhere.
- Hand-written migrations, such as FluentMigrator's, don't match EF's time-stamped names and stay files to read.
- The rules know .NET and npm only. Other generators need a line in `.gitattributes`, or a new rule and a test.

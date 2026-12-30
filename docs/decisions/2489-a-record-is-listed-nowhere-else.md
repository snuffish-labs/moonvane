# 2489. A decision record is listed nowhere but in its own file

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

`docs/decisions/README.md` had a table with a row for each record, and the docs check failed on a record without one.
So every pull request with a record added a line in the same place, at the table's end.
[0043](0043-merge-friendly-docs.md) gave the page `merge=union` in `.gitattributes`, which keeps both rows in a
`git merge` on a computer. GitHub doesn't read that setting, neither to say whether a pull request can merge nor in the
merge queue. Once one such pull request had merged, the next left the queue with a conflict, and needed `main` merged in
and the whole CI again. #2434 did on 2026-12-29: merged without `.gitattributes`, its commits conflict in that page, and
with it they don't.

The table also fell behind. A record that changes an older one was noted in the older record's row, in its Status line,
or in both, so neither place could be trusted alone.

## Decision

No page lists the records. A record's own first lines say its number, title, status and date, and a pull request that
adds a record adds that file. `docs/decisions/README.md` has the command that prints every title with its status.

A record that changes an older one is named in the older one's Status line. What only the table said is moved there.

`npm run lint:docs` fails on a table in that page that lists a record, and on a record that doesn't start with its
number, title, Status and Date. `.gitattributes` held only the union merge, so it is gone, and a merge on a computer
says the same as GitHub.

Ruled out:

- **A table a script writes, checked by `lint:docs`.** The pull request still commits its row, so it conflicts as before.
- **A table only `main` writes.** It needs a workflow that pushes to the protected `main`, for a list one command prints.
- **Rows in the order of their numbers.** Pull requests opened close together get neighbouring numbers, so their rows
  still touch.

## Consequences

- Two pull requests that each add a record merge on GitHub in any order.
- Two that change the Status of the same older record can still conflict, as they should.
- On GitHub the page no longer shows every title and status at a glance. The folder's file names say what each decides.
- A pull request opened before this one that adds a row conflicts once more. Keep this page as `main` has it.

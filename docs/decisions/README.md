# Decisions

One record per engineering choice someone could reasonably question, numbered after the pull request that adds it (below
1529, in the order they were made). A record is never edited to say something else; a new one supersedes it and says
so. Design choices for views are logged at the end of the [design base](../design/README.md#decisions-log) instead. How
to write one is in the [style guide](../style.md#kinds-of-page).

## Finding a record

The records are the files beside this page, named after what they decide. This prints each one's title with its status:

```sh
awk '/^(# [0-9]|- \*\*Status)/ { on = 1 } /^(- \*\*Date|$)/ { on = 0 } on' docs/decisions/[0-9]*.md
```

This page doesn't list them, so that two pull requests that each add one never change the same lines
([2489](2489-a-record-is-listed-nowhere-else.md)).

## Adding a record

Open the draft pull request first and give the record its number, in four digits. Copy the shape of the latest record
(Status, Date, then Context, Decision and Consequences) and link the record from the pages it changes. When it changes
what an older record decided, say so in that record's Status, with a link. A pull request adds one record at most: a
second decision goes in its own. A [combined pull request](1572-big-features-land-in-a-few-prs.md) keeps the records of
those it combines, under the numbers they have. `npm run lint:docs` fails if two records share a number, if a record
doesn't start with its number, title, Status and Date, or if a table here lists one. Why the number isn't the next free
one is in [1529](1529-records-take-the-pull-requests-number.md).

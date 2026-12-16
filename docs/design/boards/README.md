# Board renders

The canvas boards (docs/design/README.md's view table names them) rendered to PNG at 1440×900, one per theme where
the canvas draws both. `npm run compare` puts the build beside them (decision 0013).

To render a board again after the canvas changes: serve the board's `.dc.html` with the canvas type's runtime over
HTTP, open it in Playwright at 1440×900, screenshot it as `<Board>-<mocha|latte>.png` here, and say in the PR which
boards changed.

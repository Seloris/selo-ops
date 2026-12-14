patch: an unknown footer line never voids the done footer

Selo Ops' ticket #259 (its blueprint `2026-12-14-project-settings.md`) will add new lines to the done footer (`Review:` first); a reader that does not know them yet must still see the footer.

- **`scripts/footer.mjs`** accepts and ignores any `{Word}: …` line after the heading (a capitalised word right before the colon); a sentence or any other line still means no footer; `Changelog:` and `Next:` still read with no space after the colon. Three cases in `tests/fixtures/footer-cases.mjs`; Selo Ops' web mirrors it (`markdownShapes.ts`).

Version {version}.

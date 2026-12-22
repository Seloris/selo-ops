minor: the guided review in the export, step marks dropped (Selo Ops #298)

selo-flow's ` --guided-review` (`reference/rules-guided-review.md`), which replaces ` --step-by-step`, ends its turns on `ops.mjs guided-review {open|done} "{list file}"`, the work's files listed as JSON outside the repository. Selo Ops needs the list and whether the review is open to show the files to read.

- **`run.guidedReview`**, `{ step, file, list, at }`: set at each mark on the run that marks, `step` `open` or `done`, `file` the list file's path as the mark gives it (forward slashes), `list` its JSON as written. A missing file, one past 256 KB, one that is no JSON object with a `files` array, or a mark with no path keeps the last; a run that never marked a guided review has no such field. A plain root ignores the mark.
- **`ops.mjs step …` marks are ignored** and `run.stepByStep` is no longer written; a session file written before keeps its own. Additive for its readers, no schema bump.
- **The hook** no longer leaves early on a Bash call that is a guided review's mark; `ops.mjs guided-review …` itself does nothing.

Version {version}.

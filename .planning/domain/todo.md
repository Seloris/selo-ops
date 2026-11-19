# To-do item

What holds for a project's to-do items on every page: its terms and its rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `à-faire` | `TodoItem` | A piece of work the person notes for a project, to hand to its dev agent later. |
| `taille` | `size` | How big an item is: S, M, L or XL. |
| `durée estimée` | `duration` | The indicative time an item takes, within its size's range. |

## Business rules

- **BR-01** — A project's to-do list is its `.planning/todo.md`, in its base checkout (`project` BR-01), created when absent with an intro giving its format; Selo Ops reads it and writes it, one item per entry in the file's order (an id, a title, an optional description, a size, its duration, whether the size is estimated or chosen, a launch date), read again before each write so that an edit made meanwhile by hand or by an agent is kept, an entry it cannot read kept as it is and skipped; Selo Ops never commits it.
- **BR-02** — A new item (added, or converted from an idea) gets its size from one headless Claude Code run on Haiku with no tool, from its title and description: S (under an hour), M (a few hours), L (about a day) or XL (several days), with an indicative duration within that range; « Estimation… » while it runs, and a run that fails, answers out of the scale or lasts more than 60 s leaves the item with no size (« Taille ? »); an edit never estimates again.
- **BR-03** — A size the person chooses wins: it is kept as « choisie », its duration the size's range, and an estimate that arrives later never replaces it.
- **BR-04** — « Lancer un dev » hands the item's title and description to the project's dev agent as a work (`dev-agent` BR-10); once accepted, the item records the day and reads « Lancé le {date} », stays in the list until the person deletes it, and is never handed again.
- **BR-05** — Converting an idea (`project` BR-08) adds an item with the idea's title (its text cut when it has none) and its text as description, then removes the idea's line from `.planning/ideas.md`, the rest of the file kept as it is; an idea no longer in the file is refused and nothing is written.

Retired:

# To-do item

What holds for a project's to-do items on every page: its terms and its rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `à-faire` | `TodoItem` | A piece of work the person notes for a project, to hand to its dev agent later. |
| `taille` | `size` | How big an item is, by the time agents work on it: S, M, L or XL. |
| `part du quota hebdo` | `weeklyPercent` | The share of the Claude subscription's weekly usage limit an item would use, in %. |
| `part du quota 5 h` | `fiveHourPercent` | The share of the subscription's 5-hour usage limit an item would use, in %, above 100 when it spans several 5-hour windows. |
| `durée estimée` | `duration` | The indicative time an item takes, written before the quota shares: read and shown as it is, never written again. |

## Business rules

- **BR-01** — A project's to-do list is its `.planning/todo.md`, in its base checkout (`project` BR-01), created when absent with an intro giving its format; Selo Ops reads it and writes it, one item per entry in the file's order (an id, a title, an optional description, a size, its two quota shares or an earlier duration, whether the size is estimated or chosen, a launch date), read again before each write so that an edit made meanwhile by hand or by an agent is kept, an entry it cannot read kept as it is and skipped; Selo Ops never commits it.
- **BR-02** — A new item (added, or converted from an idea) gets its size from one headless Claude Code run on Haiku with no tool, from its title and description: S (under 15 minutes of agents' work, waits on the person left out), M (15 to 30 minutes), L (30 minutes to an hour) or XL (over an hour), with its share of the weekly quota (above 0, at most 100 %) and of the 5-hour quota (above 0, at most 1000 %), kept to one decimal and at least 0.1 %; « Estimation… » while it runs, and a run that fails, answers out of the scale or lasts more than 60 s leaves the item with no size (« Taille ? »); an edit never estimates again, and an estimate already written stays as it is. The run is given as a guide S 0.4 %, M 0.7 %, L 1.3 %, XL 2 % or more of the weekly quota, an approximation from 52 landed tickets (the median tokens of each size, at list price, against one reading of the quota, the usage outside the export not counted: likely an upper bound; XL from three tickets, two of them of unknown working time), the split of the 50 whose working time is known (about 30 % S, 55 % M, 12 % L, 2 % XL; quartiles 14, 19 and 26 minutes), and S 10 %, M 30 %, L 100 %, XL 200 % or more of the 5-hour quota, a guide no measure supports.
- **BR-03** — A size the person chooses wins: it is kept as « choisie », with the quota shares or the duration it already had (none when it had none), and an estimate that arrives later never replaces it.
- **BR-04** — « Lancer un dev » hands the item's title and description to the project's dev agent as a work (`dev-agent` BR-10); once accepted, the item records the day and reads « Lancé le {date} », stays in the list until the person deletes it, and is never handed again.
- **BR-05** — Converting an idea (`project` BR-08) adds an item with the idea's title (its text cut when it has none) and its text as description, then removes the idea's line from `.planning/ideas.md`, the rest of the file kept as it is; an idea no longer in the file is refused and nothing is written.

Retired:

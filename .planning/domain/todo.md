# To-do item

What holds for a project's to-do items on every page: its terms and its rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `à-faire` | `TodoItem` | A piece of work the person notes for a project, to hand to its dev agent later. |
| `taille` | `size` | How big an item is, by the time agents work on it: S, M, L or XL. |
| `part du quota hebdo` | `weeklyPercent` | The share of the Claude subscription's weekly usage limit an item would use, in %. |
| `part du quota 5 h` | `fiveHourPercent` | The share of the subscription's 5-hour usage limit an item would use, in %. |
| `durée estimée` | `duration` | The indicative time an item takes, written before the quota shares: read and shown as it is, never written again. |

## Business rules

- **BR-01** — A project's to-do list is its `.planning/todo.md`, in its base checkout (`project` BR-01), created when absent with an intro giving its format; Selo Ops reads it and writes it, one item per entry in the file's order (an id, a title, an optional description, a size, its two quota shares or an earlier duration, whether the size is estimated or chosen, a launch date), read again before each write so that an edit made meanwhile by hand or by an agent is kept, an entry it cannot read kept as it is and skipped; Selo Ops never commits it.
- **BR-02** — A new item (added, or converted from an idea) gets its size from one headless Claude Code run on Haiku with no tool, from its title and description: S (under 15 minutes of agents' work, waits on the person left out), M (15 to 30 minutes), L (30 minutes to an hour) or XL (over an hour); « Estimation… » while it runs, and a run that fails, answers out of the scale or lasts more than 60 s leaves the item with no size (« Taille ? »); an edit never estimates again. The run is given, as a base rate, the split of 50 landed tickets whose working time is known (about 30 % S, 55 % M, 12 % L, 2 % XL; quartiles 14, 19 and 26 minutes). The quota shares are never asked of it: they follow the size, whoever set it, S 0.6 % of the weekly quota and 4 % of the 5-hour one, M 0.9 % and 6 %, L 1.3 % and 10 %, XL 4 % and 30 %, whatever shares a file holds, on a delivered item too, so that every badge reads on one scale; no size, no share, and a duration written before the shares stays in their place. They are an estimate: the median tokens, subagents included, of the 121 landed tickets of each size (22 S, 49 M, 41 L, 9 XL), at list price, against readings of both quotas (two weeks, four 5-hour windows, about 7.5 full 5-hour windows making a week), at the quotas' normal rate: while Claude counts usage at half, a work takes half of them; half the tickets of a size fall between about 0.7 and 1.8 times its share. Its limits: the session that lands a ticket is not counted, tickets without a transcript are left out, S rests mostly on one project (18 of its 22) and XL on nine tickets.
- **BR-03** — A size the person chooses wins: it is kept as « choisie », with that size's quota shares at once and no new run (BR-02), or the duration written before the shares when it had one, and an estimate that arrives later never replaces it.
- **BR-04** — « Lancer un dev » hands the item's title and description to the project's dev agent as a work (`dev-agent` BR-10); once accepted, the item records the day and reads « Lancé le {date} », stays in the list until the person deletes it, and is never handed again.
- **BR-05** — Converting an idea (`project` BR-08) adds an item with the idea's title (its text cut when it has none) and its text as description, then removes the idea's line from `.planning/ideas.md`, the rest of the file kept as it is; an idea no longer in the file is refused and nothing is written.

Retired:

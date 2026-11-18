# Settings

What holds for the person's selo settings, whatever the page: its terms and its rules, as Selo Ops reads and writes them in Claude Code's user settings file. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `réglages` | `SeloSettings` | The person's selo settings on this machine, for all their selo projects. |
| `preset` | `preset` | A set of models, one per role: « Standard » or « Lean ». |
| `rôle` | `role` | A kind of agent selo runs: planner, implementer, reviewer, runner, explorer. |
| `personnalisé` | `isCustom` | A role set by hand to a model of its own, whatever its preset gives it. |

## Business rules

- **BR-01** — « Réglages » are the person's selo settings on this machine, for all their selo projects: the `SELO_` keys of the `env` block of Claude Code's user settings file (`settings.json` in `CLAUDE_CONFIG_DIR`, else `~/.claude`), which with a project's own file (BR-08) are the only files outside its own data Selo Ops writes, a landing entry's removal aside (`session` BR-01); sessions opened afterwards read them, a session already open keeps its own.
- **BR-02** — The settings are the models preset `SELO_MODELS` (« Standard » `standard`, the default: opus to plan, implement and review, haiku to run and search; « Lean » `lean`: the same with sonnet to implement), one model per role `SELO_MODEL_{ROLE}` (planner, implementer, reviewer, runner, explorer: opus, sonnet, haiku or fable; absent: « Selon le preset »), `SELO_ROUTING` (`on`, else off), `SELO_MODE`, the approvals (« Manuel » `manual`, the default: a commit on the base branch and a worktree's landing both wait for the person's yes; « Supervisé » `supervised`: commits go without asking, the landing asks; « Auto » `auto`: neither asks), and `SELO_QUESTIONS`, the questions during the work (« Aucune » `none`: selo goes to the end with no question; « Imprévus » `unforeseen`: no question at the start, selo stops only on a business choice it did not foresee; « Métier » `business`: the functional questions at the start, then as « Imprévus »; « Toutes » `all`, the default: interactive), read as the selo plugin reads them: an unknown preset as « Standard », an unknown mode or questions value as its default.
- **BR-03** — Saving reads the file again and changes only the settings the person changed: one set to « Standard », « Selon le preset », off, « Manuel » or « Toutes » leaves `env`, any other is written; a role set by hand to its preset's model stays a key of its own; every other key of the file, and a setting not changed even with a value Selo Ops does not know, stays as it is, so that no hand edit and no write of Claude Code since the window opened is lost.
- **BR-04** — A missing file reads as every setting at its default, and saving creates it; a file that is not valid JSON, or whose root or `env` is not an object, is unreadable and never written.
- **BR-05** — « Lancer les sessions en CLI », « Moniteur de bugs » (`bug-monitor` BR-02), the phone mode and its delay (`session` BR-32) are settings of Selo Ops itself, never in Claude Code's settings file (BR-01), the same for every browser that opens this Selo Ops: the first two off by default, kept in its own data; the phone mode and its delay in the export's folder, where the selo-feed plugin reads them, a file there that is unreadable read as off and rewritten whole when either is saved.
- **BR-06** — The delay before Claude Code is a whole number of seconds from 30 to 570, 570 (9 min 30) by default and when the file holds none or an invalid one, since the plugin's waiting hook is killed at 600 s; a value outside is refused and nothing is written.
- **BR-07** — The program and the model of « Dictée » are settings of Selo Ops itself, kept in its own data, never in Claude Code's settings file; each is the full path of an existing file on this machine, checked when saved; a dictation's audio is transcribed by that program with that model on this machine and never leaves it.
- **BR-08** — A project's own selo settings are `SELO_MODE` and `SELO_QUESTIONS` in the `env` block of `.claude/settings.local.json` at the project's root (personal, never versioned), which Claude Code lays over the user file for the sessions opened in that checkout: each is a value of BR-02 or « Hérité » (the key absent, any other value read as such); a setting's effective value is the project's, else the user file's (BR-09), else its default; saving follows BR-03 and BR-04 on that file, except that « Hérité » removes the key and an explicit « Manuel » or « Toutes » is written, since it overrides the user file.
- **BR-09** — While the user file holds no `SELO_MODE`, `SELO_LAND=auto` reads as « Auto », else `SELO_COMMIT=auto` as « Supervisé », else « Manuel »; while it holds no `SELO_QUESTIONS`, `SELO_PILOT=auto` reads as « Aucune », else « Toutes »; the first save that writes the user file removes `SELO_COMMIT`, `SELO_PILOT` and `SELO_LAND` and writes the mode and questions they stood for when not the default, so that no choice is lost.
- **BR-10** — A project's own file, or its `.claude` folder, that is a symbolic link is never read nor written, refused with its reason, the file it points to left untouched, since a repository can ship such a link to redirect the write to any file; the user file's link is followed (BR-01), as a dotfiles manager sets it. While a project's file exists and git does not ignore it there, the project's view says « Ce fichier n'est pas ignoré par git : ajoute .claude/settings.local.json à ton .gitignore » under its selectors, a save writing it all the same, so that a personal file does not get committed; a checkout git cannot answer for raises no warning.

## Non-goals

- Claude Code's versioned project settings file, and every key of a project's local file but `SELO_MODE` and `SELO_QUESTIONS` (BR-08): never shown nor written.

Retired:

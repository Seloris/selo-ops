# Vault settings: one vault for LifeOS and the projects' artefacts, set in « Réglages »

Pages: `life-notes` · Domain: `settings`, `life`, `app` · Components: `api`, `web`

## Spec delta
- settings + BR-37 — « Coffre » is a setting of Selo Ops itself, kept in its own data, never in Claude Code's settings file (BR-01), the same for every browser: the full path of one folder of this machine holding a git checkout with an `origin` remote, the person's private GitHub repository, shared by LifeOS and the projects' artefacts: its `LifeOS` folder holds everything of LifeOS (`life` BR-04), its `Artefacts` folder one folder per detached project, named after the project's folder of the shared companion (`project` BR-28); Selo Ops creates either folder when missing; a folder that is missing, not a git checkout or without `origin` is refused with its reason and nothing is written; an emptied field removes the setting.
- settings + Non-goal: « Writing a detached project's files into its `Artefacts` folder, and the shared companion repository of `project` BR-28 becoming the vault's: this sheet sets the folder's place and naming only. »
- life ~ BR-04 — « The vault is a folder of this machine holding a git checkout with an `origin` remote (the person's private GitHub repository, cloned by them); a note is the markdown file `{title}.md` in its filing's folder (`Areas/{Area}/` for an Area, `Areas/{Area}/{Projet}/` for a project, the root for none), so that the vault reads in Obsidian; renaming an Area or a project moves its folder; a note's title is unique in the vault, case ignored, and a title a Windows file name cannot hold is refused. » → « The vault is the folder of « Coffre » (`settings` BR-37); LifeOS's notes live in its `LifeOS` folder: a note is the markdown file `{title}.md` in its filing's folder under it (`Areas/{Area}/` for an Area, `Areas/{Area}/{Projet}/` for a project, `LifeOS` itself for none), so that the vault reads in Obsidian; renaming an Area or a project moves its folder; a note's title is unique among LifeOS's notes, case ignored, and a title a Windows file name cannot hold is refused. »
- life ~ BR-01 — « …moves its notes to the vault's root, never deleting a note. » → « …moves its notes to the vault's `LifeOS` folder, never deleting a note. »
- life + BR-10 — The vault set before « Coffre » existed, with no `LifeOS` folder, gets one the first time Selo Ops reads it: every markdown file outside `Artefacts` and dot folders moves into it, its path below it unchanged, in one commit of the vault (BR-06), so that its notes keep their filings and their links; a move another program refuses puts every note back, and the next read moves them all. A folder newly saved in « Coffre » is never rearranged: its `LifeOS` and `Artefacts` folders are made, its markdown stays where it is, so that a wrong folder never has its files moved and pushed.
- life-notes ~ FR-01 — « While no vault is set, « Choisis le dossier de ton coffre », its full path and « Enregistrer », « Un dépôt GitHub privé cloné sur cette machine : Selo y commite tes notes et les pousse, rien d'autre. », a folder that is missing, not a git checkout or without `origin` refused with its reason (`life` BR-04); once set, …and under them the vault's folder with « Changer ». » → « While no vault is set, « Aucun coffre : choisis son dossier dans Réglages. » and « Ouvrir les Réglages », which opens « Réglages » (`app` FR-08); once set, …and under them the vault's `LifeOS` folder with « Changer », which opens « Réglages ». »
- app ~ FR-08 — « …the eight sections in this order, each saying under its title when it applies: « Réponses » (FR-18), « Lancement » (FR-13), « Dictée » (FR-21), « Raccourcis » (FR-26)… » → « …the nine sections in this order, each saying under its title when it applies: « Réponses » (FR-18), « Lancement » (FR-13), « Dictée » (FR-21), « Coffre » (FR-43), « Raccourcis » (FR-26)… »
- app + FR-43 — The « Coffre » section of « Réglages » holds « Dossier du coffre », the full path of a folder (`settings` BR-37), then the two folders it gives, « LifeOS : {chemin}\LifeOS » and « Artefacts : {chemin}\Artefacts », and « Un dépôt GitHub privé cloné sur cette machine : Selo y commite tes notes et tes artefacts et les pousse, rien d'autre. »; a refused folder is said under the field with its reason, the window kept open (FR-11); saved with the others by « Enregistrer » (FR-11) and usable even when the settings file is unreadable (FR-12).

## Business decisions
- One vault setting or LifeOS's own picker? → one « Coffre » in « Réglages », the notes page's picker gone, its « Changer » opening « Réglages » (one source of truth).
- A vault already set, its notes at its root? → kept as the vault; its notes move once into `LifeOS`, in one commit (none hidden, links and filings intact).
- `Artefacts` against #276's companion? → only the folder and its naming (one subfolder per detached project, named as its companion folder); #276's `.selo/` clones and orphan branches untouched, nothing written there yet.
- One git repository or two? → one: the vault's, its sync (`life` BR-06) staging the markdown of both folders.
- #279's « Bloc-notes »? → stays in the database (`life` BR-09); the project's notes go under `LifeOS/Areas/…` with BR-04.

## Technical defaults
- Storage → the existing `app_settings` key `lifeVault` stays the one source, no data migration; the settings feature writes it through the vault's own check.
- Contract → the vault goes with Selo Ops' own settings save; the life feature's vault route and `VaultForm` are removed.
- Note paths → relative to the `LifeOS` folder, the walk limited to it; the sync keeps staging the whole vault's markdown.
- The move of BR-10 → inside the vault's serial queue, before the first read; a refused git step sets the sync `failed` (`app` FR-39) and moves nothing more.
- The demo → its vault seeded under its own `LifeOS` folder, shown read as set in « Coffre ».

### Decided during build
- A refused folder's answer? → `400` keyed `body.seloOps.vault`, its message the reason's code (`vault_missing`, `vault_not_git`, `vault_no_origin`), as « Dictée »'s paths (the front maps the code to its French text; one error shape for the window).
- The folder already set sent again? → no change, compared resolved (a trailing separator ignored) and case ignored on Windows: neither checked again nor its sync state reset (the demo's vault has no `origin`).
- When BR-10's move runs? → only on the vault set before this work (the stored `lifeVault` with no `LifeOS`), at its first read of the notes or sync, never at a save nor on the summary's count; a folder newly saved in « Coffre » gets `LifeOS` and `Artefacts` made, its root markdown left (data safety: a wrong folder must not have its files moved and pushed; orchestrator's Business decision, from the review). A move another program refuses puts every note back (`409 folder_busy` on that read), so that the next read moves them all.
- The life feature's `GET /v1/life/vault`? → removed with its `PUT` (the front reads the state from `GET /v1/life`).
- The setting emptied? → its sync state removed with it.
- How « Notes » opens « Réglages »? → through the shell's header context (`openSettings`), the window over the page, no route of its own (one window, the header's).
- A save that writes the other settings, then the vault? → the save never moves a note, so it answers `200` once written; a folder it could not make then is made at the next read, which says why (no `409` after a partial write).
- A refused folder far down « Réglages »? → its field scrolled into sight and focused when the refusal comes, said under it in LifeOS's words (`life.refusal.*`), the window kept open.
- How BR-10's move stays whole? → the notes gathered in a dot folder (`.lifeos-move`, never walked nor staged), renamed `LifeOS` at the end; each put-back on its own, one refused again kept there for the next read, the first refusal said (never a `LifeOS` with part of the notes, which would never move again).
- The move's attachments? → markdown only, as BR-10 says: an image beside a moved note stays where it was, so a relative link `![](img/x.png)` of a note of before breaks (limit; `.planning/technical-debt.md`).
- The two folders shown? → joined under the path's own separator (`\` unless the path holds only `/`), shown as soon as the field holds a path, saved or not.

## Stages
1. api — `feat(vault-settings): api — the vault set with the settings, LifeOS's notes under its LifeOS folder`
2. web — `feat(vault-settings): web — « Coffre » in Réglages, the notes page sends there`

## Tests
- api: a valid folder saved; missing, not git, no `origin` refused, nothing written; emptied removes; `LifeOS` and `Artefacts` created; a root vault's notes moved in one commit, `Artefacts` and dot folders left; notes read under `LifeOS` only, a note in `Artefacts` never listed; a note's create, rename and an Area's deletion land under `LifeOS`.
- web: the « Coffre » section's pure helpers (the two folders from a path), if any.
- browser: « Réglages » → « Coffre », a refused path then a valid one, the two folders shown; « Notes » with no vault → « Ouvrir les Réglages »; « Changer »; 1280 px and 390 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

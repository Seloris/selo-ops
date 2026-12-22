# Effort per task: one effort level per role, and one for a review

Pages: `help` · Domain: `settings`, `app` · Components: `selo-flow` (the plugin, `plugins/`), `api`, `web`

The person sets how hard each kind of agent thinks, as they set its model, and can ask another effort for one review. Ticket #300.

## Spec delta
- settings ~ BR-02 — « … absent: « Selon le preset »), `SELO_ROUTING` … » → « … absent: « Selon le preset »), one effort per role `SELO_EFFORT_{ROLE}` (the same roles: « Faible » `low`, « Moyen » `medium`, « Élevé » `high`, « Très élevé » `xhigh` or « Maximal » `max`; absent, the default whatever the preset, or unknown: « Selon Claude Code », BR-39), `SELO_ROUTING` … »
- settings ~ BR-03 — « … one set to « Standard », « Selon le preset », off … » → « … one set to « Standard », « Selon le preset », « Selon Claude Code » (a role's effort), off … »
- settings + BR-39 — A role's effort (BR-02) is the one selo gives every subagent it starts for that role, on whatever model it runs, Claude Code lowering a level the model does not support; « Selon Claude Code » gives none, so that Claude Code's own rules apply; it never changes the effort of the session itself; an effort the person asks for one review (`--effort {level}`, on the commands that take `--model`) holds for that work's reviews only, the role's setting never written.
- settings + Non-goal: « The effort of the sessions Selo Ops launches (BR-11, BR-12) and of its own runs (BR-14): Claude Code's own setting applies. »
- app ~ FR-08 — « … and a menu « Selon le preset ({model}) », opus, sonnet, haiku, fable (`settings` BR-02); … » → « … and two menus, its model, « Selon le preset ({model}) », opus, sonnet, haiku, fable, and its effort, « Selon Claude Code », « Faible », « Moyen », « Élevé », « Très élevé », « Maximal » (`settings` BR-02); … »
- app ~ FR-09 — « A role set by hand carries « personnalisé » and an arrow back to « Selon le preset »; a model the menu does not offer shows as is, as the role's choice. » → « A role whose model is set by hand carries « personnalisé » and an arrow back to « Selon le preset », its effort left as it is; a model or an effort its menu does not offer shows as is, as the role's choice. »
- help ~ FR-18 — « … `SELO_MODEL_{ROLE}`, one of the five roles named, changes one). » → « … `SELO_MODEL_{ROLE}`, one of the five roles named, changes one) and `SELO_EFFORT_{ROLE}` (the effort of one role's agents, `low` to `max`, Claude Code's own by default). »

## Business decisions
- What is a « task »? → The five roles the models already have: Planifier, Implémenter, Relire, Exécuter, Chercher (the request says « as the models are per role »).
- Effort when nothing is set? → None sent, in both presets: nothing changes until the person chooses, « Planifier » on « Élevé » for example (a default would change everyone's quota use unasked).
- What does `--effort {level}` cover? → The work's reviews, on `review`, `fastlane`, `build` and `pilot`, exactly as `--model`, and never `blueprint`; « en effort max » in a request for a review reads as it (« working as the `--model` one does », taken literally).
- Does « Planifier » or « Implémenter » apply when the session itself does the work? → No, only to the subagents of an autonomous pilot, as their models today; the session keeps the effort chosen in Claude Code.
- The effort of the sessions Selo Ops launches? → Out of this work (neither per role nor a selo command's option).

## Technical defaults
- Resolved manifest → an `efforts` object beside `models`, one entry per role, `null` when unset; an unknown value is `null` with a warning, never an error.
- Passing it → every rule or skill that passes a role's model also passes its effort when set, and says the person's setting asks for it (the Agent tool takes an effort only on an explicit instruction).
- Guard → the model hook also denies a call whose effort is not its role's, never a rewrite (auto mode can refuse a call a hook changed): `reviewer` and `runner` always, `Explore` and `Plan` when the call names none, any other agent untouched; one denial names both the model and the effort expected; no effort set, no check.
- Override → a prompt line `Effort override: {level} (asked by the person)`, first or right after `Model override:`; the hook passes it when the level is the call's own.
- Option order → ` --effort {level}` right after ` --model {model}`; a level outside the five stops the skill before any work, naming them.
- Minimum Claude Code → 2.1.292 (the Agent tool's `effort`), said in `docs/manifest.md` with `CLAUDE_CODE_EFFORT_LEVEL`, which wins over every level here; an older one with an effort set has its `reviewer` calls denied (limit accepted, nothing set is unaffected).
- Settings api → the five keys join the `env` keys read and written, the catalog gives the levels; no migration. `--effort` joins the options kept at a command's end (`session` BR-43).
- Effort menu → beside the model's in the role's line, stacked under it on a phone; « personnalisé » stays about the model.
- Shared scripts → selo-feed's copy of a script changed here follows in stage 1; the plugins' versions belong to the landing.
- Base → the branch is 22 commits behind `main`, which changed this window, the option list and the skills (`--guided-review`): sync `main` before stage 1.

### Decided during build
- What does a denial name? → Only what is wrong: the effort alone, the model alone, or both (a right value needs no repeat); it cites `SELO_EFFORT_{ROLE}`, the person's explicit ask the Agent tool wants.
- An older Claude Code with an effort set → its `runner` calls are denied too, not only `reviewer` (the guard holds both always; said in `docs/manifest.md`).
- `--model` without `--effort`, or the reverse → the role's own setting stands for the other.
- selo-feed's export → unchanged, no effort per role in it (nothing reads it).
- A session titled from its request → a trailing `--effort {level}` is dropped from the title as `--model` is (`sessions.title.ts`, the second copy of the option list).

## Stages
1. selo-flow — `feat(effort-per-task): selo-flow — an effort per role, --effort for a review, the hook guards both`
2. api — `feat(effort-per-task): api — SELO_EFFORT_{ROLE} read and saved, --effort kept as an option`
3. web — `feat(effort-per-task): web — an effort menu per role in Réglages, the help's settings`

## Tests
- selo-flow: efforts resolved (unset, set, blank, unknown with its warning, a preset changes none); the hook per agent type: effort missing, wrong, right, none set, with a wrong model too, override line first, second, or not the call's level; the skills' argument-hint and the rules carry `--effort`.
- api: read with no key, a known and an unknown value; save one, back to « Selon Claude Code » removes the key, another key and an unknown untouched value kept, a level outside the five refused; a command's trailing `--effort high` stays at its end.
- web: the form's initial value, changes sent, an unknown level kept, the arrow leaving the effort, the `env` preview.
- browser: « Réglages » at 1280 and 360 px: « Planifier » on « Élevé », saved, reopened, then back to « Selon Claude Code ».

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — api
- [x] Stage 3 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

# Session model

Pages: `sessions-live` · Domain: `settings`, `session`, `app` · Components: `api`, `web`

## Spec delta
A `~` line quoting pieces between `…` on both sides replaces each piece in place, the rest of the text unchanged.
- settings + BR-11 — « Modèle des sessions » is a setting of Selo Ops itself, kept in its own data, never in Claude Code's settings file (BR-01), the same for every browser: « Opus » (the default while never set), « Sonnet », « Haiku », « Fable », or « Selon Claude Code », which gives no model so that Claude Code's own `model` setting, else its own default, applies; « Selon Claude Code » names the `model` of the user file when it holds one (« Selon Claude Code (sonnet) »).
- settings + BR-12 — « Modèle des orchestrateurs », « Modèle du moniteur de bugs » and each project's « Modèle de l'agent dev » are settings of Selo Ops itself, kept as BR-11, each a value of BR-11 or « Par défaut » (the default while never set), which follows « Modèle des sessions » and reads « Par défaut ({modèle}) »; a dev agent, though an orchestrator, takes its project's « Modèle de l'agent dev », never « Modèle des orchestrateurs ».
- session + BR-50 — A session Selo Ops launches (BR-24) starts on one model, read at its launch: the one chosen in the launch recap (`sessions-live` FR-61) or in « Faire un retour » « Autre » (`sessions-live` FR-99); « Modèle du moniteur de bugs » for the bug monitor and its project's « Modèle de l'agent dev » for a dev agent (`settings` BR-12); « Modèle des sessions » (`settings` BR-11) for every other one: a child an orchestrator or a dev agent asks for, an « Action suivante » in a new session, a « Bug » analysis session and the fix accepted on its question, a bug's fix started from a thread, a landing; « Selon Claude Code » gives none; a resume (BR-29) never changes a session's model, so that a changed setting applies to an agent from its next start or reset.
- sessions-live ~ FR-61 — « …and remembered in the browser as FR-49, then « Nom (facultatif) »… » → « …and remembered in the browser as FR-49, then « Modèle », a choice « Opus · Sonnet · Haiku · Fable · Selon Claude Code » preset at each window with « Modèle des sessions », or « Modèle des orchestrateurs » for an orchestrator (`settings` BR-11, BR-12), the preset marked « par défaut », then « Nom (facultatif) »… »
- sessions-live ~ FR-66 — « …« Dans une nouvelle session » (« Repart d'un contexte vide, dans {dossier} »)… » → « …« Dans une nouvelle session » (« Repart d'un contexte vide, dans {dossier}, sur {modèle} », « Modèle des sessions », `settings` BR-11)… »
- sessions-live ~ FR-99 — « …« Lancer la session »; sent, a new session starts… » → « …« Modèle » as the launch recap's (FR-61), then « Lancer la session »; sent, a new session starts on that model… »
- sessions-live ~ FR-103 — « …disabled with its reason while the agent is off; switching on… » → « …disabled with its reason while the agent is off, and « Modèle », a menu « Par défaut ({modèle}) · Opus · Sonnet · Haiku · Fable · Selon Claude Code » on the agent's model (`settings` BR-12), saved at once with the toast « Modèle enregistré : appliqué au prochain démarrage de l’agent » (`session` BR-50); switching on… »
- sessions-live ~ FR-11 — « …(« fastlane · selo-ops »), whole,… » → « …(« fastlane · selo-ops »), whole, then a small tag of the session's model (`session` BR-20) by its family, « Opus », « Sonnet », « Haiku » or « Fable », the full model on hover, none when the model is unknown or of no such family, or for a launched session the export has not seen yet (`session` BR-35), so that the model a session runs on shows at a glance,… »
- sessions-live ~ FR-13 — « A card adds the whole request… » → « A card shows the model's tag of FR-11 beside its type of work, and adds the whole request… »
- app ~ FR-13 — « …disabled while the first is off (`settings` BR-05, `bug-monitor` BR-02), both saved… » → « …disabled while the first is off (`settings` BR-05, `bug-monitor` BR-02), then « Modèle des sessions » (« Opus · Sonnet · Haiku · Fable · Selon Claude Code ») and « Modèle des orchestrateurs » (« Par défaut ({modèle}) » and the same choices) (`settings` BR-11, BR-12), all saved… »

## Business decisions
- Where the default lives → « Modèle des sessions », a Selo Ops setting, « Opus » until set, with « Selon Claude Code » to pass no model (sessions ran on Claude Code's default, Sonnet, unseen; Claude Code's user file holds no `model`)
- Models offered → opus, sonnet, haiku, fable, « Selon Claude Code » (the aliases `claude --model` takes, the same list as the role models of `settings` BR-02)
- Who picks → the launch recap and « Faire un retour » « Autre », each preset with the default; a one-click launch (« Action suivante » in a new session) names the model it takes; resume untouched (BR-29 forbids an option)
- Agents → the bug monitor, each dev agent and the orchestrators each have their own setting, « Par défaut » following the general one, applied at their next start or reset; orchestrator and dev-agent children, landings (Atelier and dev agent), bug analysis and fix sessions take the general default (the person asked for their agents; those sessions are ordinary work)
- Session's model on its row → yes, a small tag by family (Opus, Sonnet, Haiku, Fable) on each row and card, none when unknown (the person's answer: the model a session runs on must show without opening it)

## Technical defaults
- Launch contract → an optional `model` on the launch body: an alias, `null` for « Selon Claude Code », absent for « Modèle des sessions » (orchestrator and dev-agent `curl` bodies unchanged); `--model {alias}` added to `claude --bg` only when one is set, `resumeArgsOf` untouched
- Storage → the general and orchestrator models with Selo Ops' app settings (`settings` BR-05's), the agents' models beside each agent's switch, per project and per agent, read and written through the routes that already carry them
- Claude Code's `model` for the « Selon Claude Code (…) » label → read from the user file the settings read already parses, never written
- Web → one model choice shared by the recap, « Faire un retour », the agent rows and « Réglages »

### Decided during build
- Settings values → `seloOps.sessionModel` an alias or `null` (« Selon Claude Code »), `seloOps.orchestratorModel` and each agent's `model` an alias, `"default"` or `null`; Claude Code's `model` served as `claudeCodeModel` beside them (the launch contract's `null`, one encoding everywhere)
- Storage of « Selon Claude Code » → the string `claude-code` in `app_settings` (a row's value is never JSON null); the agents' models in `agentModels`, project id → kind → model, « Par défaut » removing the entry (as `disabledAgents`)
- Agent model route → `PUT /v1/projects/{id}/agents/{kind}` takes `{isEnabled?, model?}`, at least one; a model alone saves without stopping, resuming nor starting the agent (BR-50: applied at its next start)
- Web model helpers → one pure module, `settings/ui/launchModels.ts` (choices, labels, « par défaut » mark, family of a model id), shared by the recap, « Faire un retour », the agent rows, « Réglages » and the model tag; the sessions, bugs and Atelier pages read the launch models from the settings query they already hold (`useCliLaunchQuery`), the Atelier newly
- Agent row « Modèle » → a small dropdown of checks beside the switch, the current model checked, its label in the trigger's tooltip; no model sent by a launch while the settings are unread (the API then takes « Modèle des sessions »)
- Model resolution → in the launch service alone: the launch's `model`, else the dev agent's or the bug monitor's own (flagged by their launch option, never `isOrchestrator`), else « Modèle des sessions »; the model schemas in a leaf `settings.models.ts` (the launch and sessions contracts would otherwise import settings.schema.ts in a cycle)

## Stages
1. api — `feat(session-model): api — model setting per launch, general default and per agent`
2. web — `feat(session-model): web — model choice in the launch recap, feedback, agent rows and settings, model tag on rows`

## Tests
- api: `launchArgsOf` with and without a model; a launch with no `model` takes the general default, `null` passes none; orchestrator recap launch keeps its chosen model; bug monitor and dev agent starts take their own setting, « Par défaut » the general; landing and bug fix launches take the general; resume args unchanged; settings save and read of both models and per-agent models, Claude Code's `model` label
- web: recap preset per kind (orchestrator or not) and the model sent; FR-99 « Autre » sends its model; agent row menu saves; Réglages saves both models; model tag from a full id and an alias per family, none for unknown, other family or a launch not seen
- browser: Réglages « Lancement » models saved and reread; recap preset and change, launched session's detail shows the model; agent row « Modèle » toast; model tag on rows and cards; 1280 and 360 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [-] Browser test: partial (the slot's demo held by another run: read-only on the dev server against the person's API, nothing saved nor launched) — Réglages « Lancement » models shown and « Par défaut » following, recap preset « (par défaut) » and change with its flag at 1280 and 360 px, agent row « Modèle » menu, model tags on rows passed; the saves, the toast, « Faire un retour » « Autre », FR-66's hint and a launched session's model not run
- [x] Spec merged

---
description: "web — what the Sessions page may import from other features. Use when changing the files it covers."
paths:
  - "web/src/features/sessions/**"
---

# web — Sessions page: imports from other features

The only imports from another feature, with what each serves (types follow their module). A shared query is the same cache. A bare FR is `sessions-live`'s.

- **projects:**
  - `useProjectsQuery`, whatever the list's width; `useFetchProjects`, read once when an « Action suivante » or « Faire un autre retour » starts a session (FR-66, FR-147).
  - `useBlueprintDetails`, `BlueprintRead` of `projectView.ts`: a plan's review (FR-218).
  - The researcher's panel (FR-130, FR-131, FR-231): `useQuestions`, `useDevelopResearchMutation`, `AskError`, `SettleError`, `AskForm`, `QuestionList`, `askErrorText`, `settleErrorText`, `settlingKey`.
  - `ProjectSettingsWindow` (FR-232) and `ProjectScratchpadWindow` (FR-234), lazy; the words `projects.scratchpad.*`.
- **settings:**
  - `useCliLaunchQuery`: the CLI mode, with `newSessionBlock` (FR-60); `seloOps.editor` for a guided review (FR-225); the swap's combination, with `comboOf`, `shortcutOf`, `shortcutParts` (FR-124).
  - `launchModels.ts`: `launchModelsOf`, `launchModelOf`, `agentModelOf`, `effectiveModel`, `modelFamilyOf`, `modelLabel`, `modelOptions`, `optionOf`, `pickedOrPreset`, `presetModelOptions`, `recapPreset` (FR-11, FR-61, FR-103).
  - `useProjectSettingsQuery` (a review's « Le code », FR-221), `useShownProjectQuestions` and `QUESTIONS` (« Nouvelle session », FR-45, FR-222, FR-248).
  - `useNotifyChoice`, behind `useSessionFlags` (FR-42); `usePluginVersionsQuery` (FR-39, FR-182, FR-233).
- **workbench:**
  - `useHandOffMutation`, `WorkbenchFailure`, `errorText`: a bug's fix or an « Action suivante » to a dev agent (`bug-monitor` BR-17, FR-107, FR-183).
  - `DevLaunchButton`, and `devLaunchDefaultsOf`, `devLaunchFlags`, `GRILL_FLAG` of `devLaunch.ts` (FR-149, FR-231).
  - `launchTestHint`, `sessionTestHint` (FR-248, FR-249); `TestDialogs`, what « Valider et merger » asks before an untested migration (`project` BR-63).
  - `useOpenWorkbench`, `useCloseWorkbench`; `WorkbenchModal`, lazy, rendered by the page itself (`isInline` in the zone of a session's detail from 1024 px, and below it beside an open session, workbench FR-01).
  - `useStartResearchMutation`, `useLaunchQaMutation`, with `MULTI_MAX` (FR-135, FR-136); `ProjectTicketDialog` and `freePresetOf` (FR-12); `RecapCard`, `useSessionRecap` (FR-116).
  - A session's ticket (FR-145, FR-156, FR-181, FR-214, FR-215, FR-252): `useTicketsQuery` (only while a session's detail is open), `useTicketsQueries`, `useArchivedTicketsQueries` (`ticket` BR-26), `ticketOfSession`, `sessionStepOf`, `ticketPillOf`, `TicketPill`, the `Ticket` type of `board.ts`, and of `TicketParts.tsx` `SessionTicket`, `TicketStatusChip`, `TicketStep`, `TicketSteps`, `TYPE_COLOR`, `TYPE_ICON`, `SessionBug` (FR-150).
- **trust:** `TRUST_STEP_HEADERS`, `useTrustStep`, `sendAskingTrust`: « Nouvelle session » (FR-62) and an agent's start, switch or reset (FR-255) refused for trust open app FR-47's step and go on; every other launch sends no header, its refusal worded and shown by the header's notice (app FR-48).
- **bugs:** `useBugsQuery`, `monitorCount` (FR-100), `bugsNotedIn`, `fixProjectOf`, `fixTextOf`, `fixBlockOf`, `fixBlockText` (FR-107).
- **servers:** `useServersQuery` (every 30 s), `projectToneOf`, `projectSummaryText`; `ServerModal`, lazy, `isInline` as `WorkbenchModal` (FR-179); the words `servers.confirm.*` of a program « Lancé ailleurs » (FR-257).
- **question-sheets:** `QuestionSheetView`, `useSheetEntry`, `SheetChips` (FR-166 to FR-174).

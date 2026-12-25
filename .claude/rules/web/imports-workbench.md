---
description: "web — what the Dashboard Projet may import from other features. Use when changing the files it covers."
paths:
  - "web/src/features/workbench/**"
---

# web — Dashboard Projet (`workbench`): imports from other features

The only imports from another feature, with what each serves (types follow their module). A shared query is the same cache. A bare FR is `workbench`'s.

- **projects:** `useProjectsQuery`; `ChangelogTimeline`, `useProjectChangelogQuery`, `useChangelogLinksQuery`, `localDay` (FR-12); `projectsKeys`, whose queries its mutations read again.
- **settings:** `useProjectSettingsQuery`, `useShownProjectQuestions` (FR-01, FR-84); `useCliLaunchQuery` with `newSessionBlock` (FR-30, FR-39); `launchModelsOf`, `launchModelOf`, `effectiveModel`, `modelLabel`, `optionOf`, `presetModelOptions` (FR-47, FR-53); `effortLabel` (FR-53).
- **sessions:**
  - `useSessionsQuery` (its `agents`, the dev agent, FR-48); `useOlderArchivedQuery`, `withOlderArchived` (`session` BR-64); `sessionsKeys`, read again after a research or a test's act.
  - A session started (FR-37, FR-38): `NewSessionDialog`, `useLaunchSessionMutation`, `LaunchFailure`, and `parsePrefs`, `PREFS_KEY`, `modelSentOf`, `recetteOf` of `newSession.ts`.
  - « Nouveau ticket » (FR-24, FR-36 to FR-41): `AgentIcon`, `agentName`, `useAgentMutation`, `AgentPicker`; its files (FR-55): `useAttachments`, `AttachButton`, `AttachmentDrop`, `uploadAttachment`; the files of a problem found during a test (FR-81): those and `AttachmentPreview`.
  - Merged sessions archived (FR-51): `useSessionFlags`, `useArchiveSessionsMutation`, `mergedSessionsOf`, `mergeArchiveBatchesOf`, `mergeArchiveToastOf`.
  - A PR's changes (FR-33): `FilesWindow`, `buildFileTree`, `orderedFiles`, the `FileSummary` and `FileDiff` types.
  - A ticket's detail: `MessageMarkdown`, `StateLabel` (FR-42), `workLabel`, `laneColor` (FR-52), `toneOf` (FR-68); of `usage.ts` `exactTokens`, `formatTokens`, `totalTokens`, `TOKEN_KINDS` (FR-49); of `panelWidth.ts` `GRIP_COLUMN`, `MIN_PANEL_WIDTH`, `PANEL_WIDTH_STEP`, `clampPanelWidth`, `parsePanelWidth` (FR-57).
  - `useQuotaConfirm`, `sendAskingQuota`: every launch of its own, its landings and its « File de test » acts (FR-78 to FR-83), asks the quota's question.
  - The sessions waiting for the app's one instance (FR-85): `useInstanceHandOver`, `InstanceHandOver`, `HandOverState`, `placeText`; the word `sessions.instance.state` (FR-78).
  - The words `sessions.new.cliOff`, `sessions.new.apiDown`: a recette that cannot start.

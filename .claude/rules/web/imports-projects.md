---
description: "web — what the Projects page may import from other features. Use when changing the files it covers."
paths:
  - "web/src/features/projects/**"
---

# web — Projects page: imports from other features

The only imports from another feature, with what each serves (types follow their module). A shared query is the same cache. A bare FR is `projects`'s.

- **sessions:**
  - Its live sessions and its panel: `useSessionsQuery`, `isOpen`, `age`, `toneOf`; of `panelWidth.ts` `MIN_PANEL_WIDTH`, `PANEL_WIDTH_STEP`, `clampPanelWidth`, `parsePanelWidth`; of `usage.ts` `exactTokens`, `formatTokens`, `totalTokens`, `TOKEN_KINDS`.
  - `sessionsKeys`: the list read again once a proposal is settled (`researcher` BR-05) or a setup or an update starts.
  - « Ajouter un projet », its guide's « Reprendre », « Mettre à jour » (FR-28, FR-29, FR-41, FR-46): `useQuotaConfirm`, `sendAskingQuota`, `PREFS_KEY`, `parsePrefs`, the words `sessions.new.cliOff` and `sessions.new.apiDown`.
  - An add's guide (FR-46, FR-48): `useDevAgentMutation`, `LaunchFailure`, `launchFailureText`, `replyErrorText`, the words `sessions.state.*`.
  - The logo (FR-31): `useProjectLogosQuery`, `LogoTile`, `logoOf`.
- **settings:**
  - « Réglages du projet » (FR-26): `useProjectSettingsQuery`, `useSaveProjectSettingsMutation`, `ProjectSettingsFailure`, and of `settingsForm.ts` `FLOW`, `INHERIT`, `REVIEW_CHOICES`, `TEST_QUEUE`, `isBranchName`, `isOutputStyle`, `outputStyleLabel`, `outputStyleOptions`, `shownChoiceOf`, `shownFlowOf`, `shownOutputStyleOf`, `shownTestQueueOf`.
  - `useCliLaunchQuery`, `newSessionBlock`: a launch disabled while the CLI mode is off or unread (FR-29, FR-41, FR-46, FR-48); `useSaveSettingsMutation`, `settingsKeys`: the CLI mode turned on from « Ajouter un projet » and read again (FR-42).
  - `usePluginVersionsQuery`, `developedOf`, `updateSessionOf` (FR-05, FR-32, FR-40, FR-41); `settingsKeys`, the versions read again once an update starts.
- **workbench:** `DevLaunchButton`, `devLaunchDefaultsOf` (workbench FR-53); `useOpenWorkbench`; « Branche de base » (FR-39): `useBaseBranchQuery`, `useSaveBaseBranchMutation`, `WorkbenchFailure`.
- **trust:** `TRUST_STEP_HEADERS`, `useTrustStep`, `sendAskingTrust`: the add or « Reprendre » refused for trust opens its step and goes on (FR-29, FR-46, app FR-47).
- **life:** the words `life.project.scratchpad.placeholder`, `saving`, `saved`, `failed` (sessions-live FR-234).
- **apps:** the apps of an add's guide (FR-48): `useAppsQuery`, `useAppActionMutation`, `AppActionError`; of `apps.ts` `guideStateOf`, `actionErrorText`; the words `apps.card.openBrowser`.
- **servers:** `heldText`: why an app of the guide starts nothing (FR-48).

---
description: "web — imports across features. Use when changing the files it covers."
paths:
  - "web/src/features/**"
---

# web — imports across features

The only imports from another feature, by the page or feature that reads, then by source feature. A shared query is the same cache; the Dashboard Projet is `workbench`.

## Projects page

- **sessions:** `useSessionsQuery` and the pure helpers `sessionText.ts`, `panelWidth.ts`, `isOpen` of `sessionView.ts` and `usage.ts` (an answer's tokens), for its live sessions and its panel; `sessionsKeys`, by which its `useQuestions` reads the sessions' list again once a proposal is settled (its agents' counts, `researcher` BR-05). « Ajouter un projet » and « Mettre à jour » (projects FR-28, FR-29, FR-41): `useQuotaConfirm` and `sendAskingQuota` (a setup or an update at the quota's threshold), `sessionsKeys` (the list read again once one starts), `PREFS_KEY` and `parsePrefs` of `newSession.ts` (« Mode auto », sessions-live FR-61), and the words `sessions.new.cliOff` and `sessions.new.apiDown` (FR-60).
- **settings:** a project's own selo settings, `useProjectSettingsQuery`, `useSaveProjectSettingsMutation`, and `FLOW`, `INHERIT`, `REVIEW_CHOICES`, `isBranchName`, `shownFlowOf`, `shownChoiceOf`, `isOutputStyle`, `outputStyleLabel`, `outputStyleOptions`, `shownOutputStyleOf`, `shownTestQueueOf` and `TEST_QUEUE` of `settingsForm.ts`, with `ProjectSettingsFailure` (its code) (projects FR-26); `useCliLaunchQuery` for the presets of `ProposalList` (sessions-live FR-131). `useCliLaunchQuery` and `newSessionBlock`: « Ajouter un projet » and « Mettre à jour » disabled while the CLI mode is off or unread (projects FR-29, FR-41). `usePluginVersionsQuery` and `developedOf`: the developed selo-flow and selo-feed for a card's « selo » line, the view's facts and « Configuration » (projects FR-05, FR-32, FR-40); `updateSessionOf` and `settingsKeys` (the versions read again once an update starts): « Mettre à jour » (projects FR-41).
- **workbench:** `DevLaunchButton`, with `devLaunchDefaultsOf` and the `DevLaunch` types of `devLaunch.ts`, for a « Développement »'s « Oui » in `ProposalList` (workbench FR-53, sessions-live FR-131), and « Lancer un dev » in `QuestionList` (sessions-live FR-231); `useOpenWorkbench`. `useBaseBranchQuery`, `useSaveBaseBranchMutation` and `WorkbenchFailure` (its code): « Branche de base » in « Réglages du projet » (projects FR-39).
- **sessions** (« Réglages du projet », projects FR-31): `useProjectLogosQuery`, `LogoTile` of `ProjectLogo.tsx` and `logoOf` of `projectLogo.ts`, the project's logo in its header.
- **life:** the words `life.project.scratchpad.placeholder`, `saving`, `saved` and `failed`, for a project's « Bloc-notes » (sessions-live FR-234).

## Sessions page

- **projects:**
  - `useProjectsQuery`, whatever the list's width: the « Nouvelle session » window (sessions-live FR-44), a free session's « Orchestrer la suite » (FR-96), the project holding a session's folder, which « Faire un retour de bug » needs (FR-99), a session's landing entry (FR-105), each project block's « Dashboard Projet » (FR-106), a plan's review, its blueprint's decisions and stages (FR-218).
  - `useFetchProjects`, read once when an « Action suivante » or « Faire un autre retour » starts a new session (sessions-live FR-66, FR-147).
  - The researcher's panel: `useQuestions` (`AskError`, `SettleError`), `AskForm`, `QuestionList`, and `askErrorText`, `settleErrorText` and `settlingKey` of `questions.ts` (sessions-live FR-130, FR-131, FR-231). `useDevelopResearchMutation` with `SettleError` and `settleErrorText`: « Lancer un dev » from a research's own detail and menus (FR-231).
  - `ProjectSettingsWindow` (lazy), « Réglages du projet » over the page, opened by a project block's « Réglages » (sessions-live FR-232); `ProjectScratchpadWindow` (lazy), its « Bloc-notes », with the words `projects.scratchpad.*` (FR-234).
- **settings:**
  - `useShownProjectQuestions` and the `QUESTIONS` choices and `ProjectChoice` type of `settingsForm.ts`: the project's « Questions », « Revue », « Nouveau worktree » and « File de test » in the « Nouvelle session » window (sessions-live FR-45, FR-222, FR-248).
  - `useProjectSettingsQuery`: the project's « Relecture du code » for a review's « Le code » (sessions-live FR-221).
  - `useCliLaunchQuery` and `newSessionBlock`: the CLI mode (sessions-live FR-60, FR-66, FR-71, FR-99, FR-147). The same query through `comboOf`, `shortcutOf` and `shortcutParts` of `shortcut.ts`: the swap's combination (FR-124).
  - `useCliLaunchQuery` and `launchModelsOf` of `launchModels.ts`: the launch models, also for « Faire un autre retour », the agent rows' « Modèle » and the model tag (sessions-live FR-11, FR-61, FR-66, FR-103, FR-147).
  - `useNotifyChoice`, behind its `useSessionFlags` (sessions-live FR-42).
  - `useCliLaunchQuery`'s `seloOps.editor`: « Éditeur de code » for a guided review's editor (sessions-live FR-225, `settings` BR-36).
  - `usePluginVersionsQuery`: the developed selo plugins, for a session's badge, its context menu's « Recréer » and its detail's plugin lines (sessions-live FR-39, FR-182, FR-233).
- **workbench:**
  - `useHandOffMutation`, `WorkbenchFailure` and `errorText` of `workbenchView.ts`: the conversation thread hands a bug's fix to Selo Ops' dev agent (`bug-monitor` BR-17, sessions-live FR-107), and an « Action suivante » goes to a project's dev agent (FR-183).
  - `DevLaunchButton`, with `devLaunchDefaultsOf` and the `DevLaunch` types of `devLaunch.ts` (workbench FR-53): the fix buttons, the « Action suivante » of a dev command (`DevNextButton`, and `devLaunchFlags` in `nextLaunched.ts`, sessions-live FR-149), and « Lancer un dev » in a research's detail (FR-231).
  - `launchTestHint` and `sessionTestHint` of `testChoice.ts`: « Passer par la file de test » in the « Nouvelle session » window and the session's head (sessions-live FR-248, FR-249). `TestDialogs`: what « Valider et merger » asks before an untested migration (`project` BR-63).
  - `useOpenWorkbench`; `WorkbenchModal`, rendered by the page itself (lazy, `isInline` in the zone of a session's detail from 1024 px, and below it beside an open session, workbench FR-01, sessions-live FR-123) and closed with `useCloseWorkbench`.
  - `useStartResearchMutation` and `useLaunchQaMutation`: the « Nouvelle session » window starts a research or a recette, its text held to `MULTI_MAX` of `multiAction.ts` (sessions-live FR-135, FR-136).
  - `ProjectTicketDialog` (the « Nouveau ticket » window, with `useTicketCreation`, also the Dashboard Projet's), opened by a project block's « + »; its « Session libre… » opens the page's « Nouvelle session » window on `freePresetOf` of `launcher.ts` (sessions-live FR-12).
  - `RecapCard`, at the top of a developer's or a landing session's detail, from `useSessionRecap` (the Dashboard Projet's landings, landed PR and entry files queries, and the projects' `useProjectChangelogQuery` and `useChangelogLinksQuery`, the same caches, sessions-live FR-116).
  - `useTicketsQuery` (only while a session's detail is open), `ticketOfSession` of `ticketSessions.ts`, `sessionStepOf` of `ticketMove.ts`, `SessionTicket`, `TicketStatusChip`, `TicketStep` and `TicketSteps` of `TicketParts.tsx`: a session's ticket (sessions-live FR-145), its status among the infos (FR-214), its work's current step in the head and its steps among the infos (FR-215), `ticketPillOf` and `TicketPill` of `ticketPill.ts` with `TYPE_COLOR` and `TYPE_ICON`: a « #n »'s pill (FR-181), and with the `Ticket` type of `board.ts` the list « # » opens (FR-252), a guided review's « Construction · relecture » as `buildingLabel` (FR-224). `useTicketsQueries` (the projects of the listed landings) with `ticketOfSession`: the tickets of a landing's works (FR-156). `useArchivedTicketsQueries` beside both: their archived tickets (`ticket` BR-26). `SessionBug`: the bugs a research noted, read from the bugs' query (FR-150).
- **bugs:** `useBugsQuery` and, of `bugView.ts`, `monitorCount` for the monitor's chip (sessions-live FR-100), and `bugsNotedIn`, `fixProjectOf`, `fixTextOf`, `fixBlockOf` and `fixBlockText`, also in the conversation thread, for the fix buttons of the monitor's thread (FR-107).
- **servers:** `useServersQuery` (every 30 s) with `projectToneOf` and `projectSummaryText` of `servers.ts` for each project block's « Serveur » button; `ServerModal` (lazy, `isInline` in the zone of a session's detail as `WorkbenchModal`, sessions-live FR-179).
- **question-sheets:** `QuestionSheetView` in the place of a session's detail, `useSheetEntry` for its entry, `SheetChips` for the row's and card's counts (sessions-live FR-166 to FR-174).

## Bugs

- **sessions:** the `ConversationMessage` type of `conversation.ts`, for `bugView.ts` (the bugs a thread notes, sessions-live FR-107).

## Dashboard Projet

- **projects:** `useProjectsQuery` for its project; the journal, `ChangelogTimeline`, `useProjectChangelogQuery`, `useChangelogLinksQuery` and `localDay` of `changelog.ts` (workbench FR-12); `projectsKeys`, whose queries its mutations read again.
- **settings:**
  - `useProjectSettingsQuery` and `useShownProjectQuestions`: its project's selo settings, its « Revue » in the header (workbench FR-01), its « File de test » in « Nouveau ticket » (FR-84). `newSessionBlock` (workbench FR-30, FR-39).
  - `useCliLaunchQuery` and `launchModelsOf` of `launchModels.ts`: the recap's « Modèle » (sessions-live FR-61), and `seloOps.ticketModel` for « Analyse en cours avec {modèle}… » (workbench FR-47). `effectiveModel` of `launchModels.ts`: the « Nouveau ticket » entry. `effortLabel` and the `Catalog` type of `settingsForm.ts`: a dev launch's « Effort » (workbench FR-53).
- **sessions:**
  - `useSessionsQuery` (its `agents`): the dev agent, also for « Lancer un dev » (workbench FR-48).
  - `useOlderArchivedQuery` and `withOlderArchived` of `sessionView.ts`: the older archived sessions, for a ticket's sessions and a PR's developer (`session` BR-64).
  - `MessageMarkdown` renders an entry's body; `NewSessionDialog`, `useLaunchSessionMutation` and the `newSession.ts` prefs start a session (workbench FR-37, FR-38).
  - The « Nouveau ticket » entry (workbench FR-24, FR-36 to FR-41): `AgentIcon`, `agentName` of `agentsStrip.ts`, `useAgentMutation`, and `AgentPicker` of `NewSessionDialog`.
  - `useAttachments`, `AttachButton`, `AttachmentDrop` and `uploadAttachment`: the files attached to the « Nouvelle session » window's request and to a ticket (workbench FR-55, sessions-live FR-133).
  - `useSessionFlags`, `useArchiveSessionsMutation`, `mergedSessionsOf` and `mergeArchiveBatchesOf` of `sessionView.ts`, and `mergeArchiveToastOf` of `sessionText.ts`: archiving a project's merged sessions (workbench FR-51).
  - `FilesWindow`, with `buildFileTree` and `orderedFiles` of `fileTree.ts` and the `FileSummary` and `FileDiff` types: a PR's changes (workbench FR-33).
  - `usage.ts`: a ticket's analysis tokens (workbench FR-49). `panelWidth.ts`: the ticket detail's width (workbench FR-57).
  - `StateLabel` of `SessionBits.tsx`: a ticket's sessions in its detail, and its session's state on its card (workbench FR-42); `workLabel` and `laneColor` of `sessionText.ts`: the lane of an orchestrator's children there (workbench FR-52); `toneOf` of `sessionText.ts`: those children counted by state on the board (workbench FR-68).
  - `useQuotaConfirm` and `sendAskingQuota`: its landing mutations ask the quota's question, its « File de test » acts too (`useTestQueue.ts`, workbench FR-78 to FR-83). `sessionsKeys`: a research it starts, and those acts, read the sessions' list again.

## App shell

- **sessions:**
  - `useSessionsQuery`, on every page, in the background: the desktop bridge (`useDesktopBridge`, `desktop` FR-05, FR-06), the app icon's look (`useLook`, app FR-24, FR-25) and the sessions' sounds (`useSessionSounds`, with `frontOf` of `detailSwitch.ts`, app FR-33), with `stateOf`, `isOpen`, `isClosedToValidate`, `isResuming`, `isTodo` and `isAlwaysPinned` of `sessionView.ts` and `stateLabel` of `sessionText.ts`.
  - The notification centre (app FR-35, FR-36): the same query (its `projects` for « Par projet », its sessions for « Session introuvable »), `useProjectLogosQuery`, `LogoTile` of `ProjectLogo.tsx`, `logoOf` of `projectLogo.ts`, `age` of `sessionText.ts` and `REFRESH_MS` of `useSessionsQuery.ts`.
  - `QuotaConfirmProvider`, provided to every page: the question of a hand launch the quota holds (`session` BR-68). `useUsageQuotasQuery`, and `quotaHoldText` and `quotaHoldName` of `usageQuotas.ts`: the quota's hold in the header (app FR-37).
- **settings:**
  - `useNotifyChoice` for the bell, `settingsKeys` for its device's `usePushDevice`, `useSaveSoundsMutation` for the bell's « Ne pas déranger » and « Volume » (app FR-05).
  - The settings window: `SettingsDialog`, `PluginVersionsPanel` (« Plugins selo », app FR-44), the `settings` data hooks, `refusedPaths` and `refusedVault` of `settingsForm.ts` (app FR-08, FR-21, FR-43).
  - `useCliLaunchQuery`: the dictation of every text field (whether the program and the model of « Dictée » are both set, app FR-19); through `shortcut.ts`, the Dashboard Projet's combination (app FR-31).
- **workbench:** `WorkbenchModal` (lazy), a `Modal` opened over any page but Sessions live while the address holds `?atelier={project id}`, closed with `useCloseWorkbench`, the last one opened on its shortcut with `useOpenWorkbench`, same file (app FR-31).
- **projects:** `parseChangelog` and `ChangeEntry` of `changelog.ts`, for the update badge on the app's own changelog (app FR-28).
- **servers:** `useServersQuery` (every 30 s, the page's 5 s on the same cache), for the « Serveurs » tab's count (app FR-03).
- **help:** `HelpDialog`, the help's popup.
- **life:** `useLifeQuery` of `life`, for the space switch's count (app FR-38).

## Stats page

- **sessions:** `usage.ts` (token formats and shares), `sessionText.ts` (a top session's type of work and age).
- **workbench:** `sizeText` of `cleanup.ts`, for its disk usage (stats FR-12).

## Settings

- **sessions:** `sessionsKeys`: the save reads the sessions' list again (« Archivées récentes », `settings` BR-18). The words `sessions.new.cliOff` and `sessions.new.apiDown`: « Tout mettre à jour » disabled (app FR-45).
- **projects:** « Mettre à jour » and « Tout mettre à jour » of « Plugins selo » (app FR-45): `useSeloUpdate`, the pure helpers of `seloUpdate.ts`, `SeloUpdateAction` and `ProjectToast`.
- **life:** `lifeKeys`: a save that moved « Coffre » reads LifeOS and its notes again; the words `life.refusal.vault_missing`, `vault_not_git` and `vault_no_origin`, for a refused folder (app FR-43, `settings` BR-37).

## LifeOS

- **settings:** `vaultFoldersOf` of `settingsForm.ts`, the vault's `LifeOS` folder under « Notes » (`life-notes` FR-01).

## Deliveries page

- **projects:** `parseEntry`, `localDay`, `frenchDate` and `relativeDay` of `changelog.ts`, and `InlineMarkdown`.
- **sessions:** `orderedBy`, `SESSIONS_SETTINGS_KEY` and `projectOrderOf` of `projectOrder.ts`, for the projects' order (deliveries FR-03).
- **workbench:** `useTicketsQueries` and `useArchivedTicketsQueries` (`ticket` BR-26), `ticketOfSession` of `ticketSessions.ts` and `useOpenWorkbench`, for an entry's ticket and PR (deliveries FR-04).

## Servers page

- **sessions:** `useSessionsQuery` (its `projects` matched by name), `useProjectLogosQuery`, `LogoTile` of `ProjectLogo.tsx` and `logoOf` of `projectLogo.ts`, for a project's logo (servers FR-02); `ProjectChecklist`, and `orderedBy`, `SESSIONS_SETTINGS_KEY`, `projectOrderOf`, `hiddenProjectsOf`, `hidingOf` and `projectTabOf` of `projectOrder.ts`, for Sessions live's « Projets » selection and order (servers FR-16); `parseFolded` and `toggleFolded` of `agentsStrip.ts`, for its folds (servers FR-17).

## Apps page

- **sessions:** `useSessionsQuery` (its `projects` matched by name), `useProjectLogosQuery` and `logoOf` of `projectLogo.ts`, `LogoTile` of `ProjectLogo.tsx`, for a project's logo (apps FR-02).
- **servers:** `StatePill` of `ServerRows.tsx`, `ageText`, `hostOf` and the `Tone` type of `servers.ts`, for a card's state, URL and « depuis {durée} » (apps FR-02), and the servers' words (`servers.state.*`, `servers.error.*`, `servers.confirm.*`) for its states, refusals and stop confirmation (apps FR-03, FR-04).

## Question sheets

- **sessions:**
  - `sessionsKeys`, `REFRESH_MS`, `ActionFailure` and `actionFailureOf`, `useReplyQueue` (a request queued, sessions-live FR-169), `StateLabel`, `MessageMarkdown`, `isLaunch`, the `Session` type, `useIsSmall` of `SessionDetail.tsx` and `replyErrorText` of `reply.ts`.
  - A sheet's discussions (sessions-live FR-171, FR-172): `ConversationThread` (its `extras` slot, a message's points and conclusions), `condenseMessages` of `conversationText.ts`, `useSessionQuery` with `WaitList` and `WaitAnswers` (a discussion's waits), `useQuotaConfirm` with `sendAskingQuota` (a first message at the quota's threshold).

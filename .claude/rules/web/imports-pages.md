---
description: "web — what the other pages may import from other features. Use when changing the files it covers."
paths:
  - "web/src/features/{apps,bugs,deliveries,help,life,question-sheets,servers,settings,stats}/**"
---

# web — The other pages: imports from other features

The only imports from another feature, with what each serves (types follow their module). A shared query is the same cache.

- **Bugs** ← sessions: the `ConversationMessage` type (sessions-live FR-107).
- **Stats** ← sessions: of `usage.ts` `exactTokens`, `formatTokens`, `totalTokens`, `TOKEN_KINDS`, `percentText`, `widthPercent`, `cacheReuse`; `age`, `laneColor`, `workLabel`. ← workbench: `sizeText` (stats FR-12).
- **Settings** ← sessions: `sessionsKeys`, the list read again on a save (`settings` BR-18); the words `sessions.new.cliOff`, `sessions.new.apiDown` (app FR-45). ← projects, « Mettre à jour » (app FR-45): `useSeloUpdate`, `refusalsAfter`, `seloUpdateView`, `updateToastOf`, `updatableOf`, `SeloUpdateAction`, `ProjectToast`. ← life: `lifeKeys`, LifeOS read again once « Coffre » moved; the words `life.refusal.vault_missing`, `vault_not_git`, `vault_no_origin` (app FR-43).
- **LifeOS** ← settings: `vaultFoldersOf` (`life-notes` FR-01).
- **Deliveries** ← projects: `parseEntry`, `localDay`, `frenchDate`, `relativeDay`, `InlineMarkdown`. ← sessions: `orderedBy`, `SESSIONS_SETTINGS_KEY`, `projectOrderOf` (deliveries FR-03). ← workbench: `useTicketsQueries`, `useArchivedTicketsQueries`, `ticketOfSession`, `useOpenWorkbench` (deliveries FR-04).
- **Servers** ← sessions: `useSessionsQuery` (its `projects` matched by name), `useProjectLogosQuery`, `LogoTile`, `logoOf` (servers FR-02); `ProjectChecklist`, `orderedBy`, `SESSIONS_SETTINGS_KEY`, `projectOrderOf`, `hiddenProjectsOf`, `hidingOf`, `projectTabOf` (servers FR-16); `parseFolded`, `toggleFolded` (servers FR-17).
- **Apps** ← sessions: `useSessionsQuery` (as Servers), `useProjectLogosQuery`, `LogoTile`, `logoOf` (apps FR-02). ← servers: `StatePill`, `ageText`, `hostOf`, `heldText`, `instanceTurnText`, the `Tone` type; the words `servers.state.*`, `servers.error.*`, `servers.confirm.*` (apps FR-03, FR-04).
- **Question sheets** ← sessions: `sessionsKeys`, `REFRESH_MS`, `ActionFailure`, `actionFailureOf`, `useReplyQueue` (sessions-live FR-169), `StateLabel`, `MessageMarkdown`, `isLaunch`, `useIsSmall`, `replyErrorText`; its discussions (sessions-live FR-171, FR-172): `ConversationThread` (its `extras` slot), `condenseMessages`, `useSessionQuery`, `WaitList`, `WaitAnswers`, `useQuotaConfirm`, `sendAskingQuota`.

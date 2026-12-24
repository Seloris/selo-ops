---
description: "web — what the app shell may import from the features. Use when changing the files it covers."
paths:
  - "web/src/features/app/**"
---

# web — App shell: imports from the features

The only imports from another feature, with what each serves (types follow their module). A shared query is the same cache.

- **sessions:**
  - `useSessionsQuery`, on every page, in the background: the desktop bridge (`desktop` FR-05, FR-06, BR-07), the app icon (app FR-24), the sounds (app FR-33, with `frontOf`); with `stateOf`, `bucketOf`, `isOpen`, `isClosedToValidate`, `isQuotaWaiting`, `isResuming`, `isTodo`, `isAlwaysPinned` of `sessionView.ts`, `stateLabel`.
  - The notification centre (app FR-35, FR-36): `useProjectLogosQuery`, `LogoTile`, `logoOf`, `age`, `REFRESH_MS`.
  - `QuotaConfirmProvider`, given to every page (`session` BR-68); `useUsageQuotasQuery`, `quotaHoldText`, `quotaHoldName` (app FR-37).
- **settings:** `useNotifyChoice`, `settingsKeys`, `useSaveSoundsMutation`: the bell (app FR-05); `SettingsDialog`, `PluginVersionsPanel`, `useSettingsQuery`, `useSaveSettingsMutation`, `refusedPaths`, `refusedVault`: the settings window (app FR-08, FR-43, FR-44); `useCliLaunchQuery`: every field's dictation (app FR-19) and, with `comboOf`, `shortcutOf`, `DEFAULT_DASHBOARD_SHORTCUT`, the Dashboard Projet's shortcut (app FR-31).
- **workbench:** `WorkbenchModal`, lazy, over any page but Sessions live while the address holds `?atelier={project id}`; `useOpenWorkbench`, `useCloseWorkbench` (app FR-31).
- **projects:** `parseChangelog` and the types of `changelog.ts` (app FR-28). **servers:** `useServersQuery` (every 30 s, app FR-03). **help:** `HelpDialog`. **life:** `useLifeQuery` (app FR-38). **trust:** `TrustStepProvider`, given to every page (app FR-47), and `RefusedFolders`, the notice under the header (app FR-48).

# api — Reads the selo ops export and serves it as a JSON API

```component
kind: api
stack: react-express
layers: [db, services, routes]
commands:
  build: npm run build
  test: npx vitest run
  lint: npx eslint {files}
  handoff: npx tsx scripts/export-openapi.ts openapi.json
  serve: npm run db:migrate && npm run dev
  demo: npm run demo
port: 3000
demo_port: 3101
```

All commands run from this component's path. The `test` command runs every test, route tests included: they use an in-memory PGlite database and touch no external system. Narrow it while iterating with `npx vitest run {file or folder}` or `-t "{test name}"`.

## Structure

One folder per feature, the same files in every feature:

```
src/
  app.ts                    createApp({ db, clock }): the Express app, no listen (tests use it)
  server.ts                 reads the configuration, binds the port, then opens the database and serves the app
  config.ts                 environment variables, parsed with zod once at start-up
  db/
    schema.ts               re-exports every feature's tables (the Drizzle schema entry point)
    client.ts               opens the database: PGlite locally and in tests, node-postgres in deployment
  demo.ts                   the demo: in-memory PGlite, migrated and seeded at each start, on its own port
  seed/demo.ts              seedDemo(db, clock): the rows the browser tests need, through the repositories
  features/{feature}/
    {feature}.schema.ts     zod contracts of the routes (params, query, body, responses), registered for OpenAPI
    {feature}.table.ts      Drizzle tables and relations of the feature
    {feature}.repository.ts the only place that queries the feature's tables
    {feature}.service.ts    business rules: takes plain inputs, returns plain outputs, throws AppErrors
    {feature}.routes.ts     the Express router: guard, validation, call to the service, response
  shared/
    errors.ts               AppError and its subclasses, the problem-details middleware
    validate.ts             the zod validation middleware
    clock.ts                the Clock interface and its system implementation
    hosts.ts                hostGuard: the Host allowlist and the Origin check of writes (`app` FR-14)
    listen.ts               bindPort: the port bound before the database opens, so a second API on the same port stops
    openapi.ts              the OpenAPI registry and document builder
drizzle/                    generated migrations (SQL + meta), never edited by hand
scripts/export-openapi.ts   imports the features' schema modules and the registry, writes the OpenAPI document; no database, no listen
test/
  setup.ts                  in-memory PGlite, migrations, createApp, test clock
  {feature}/                one test file per router (route tests) and per service when its rules need it
```

The layers, in the order a stage implements them: `db` (tables, migration), `services` (repository and service, with their tests), `routes` (contracts, router, route tests).

## Package scripts

| Script | Does |
|---|---|
| `build` | `tsc -p tsconfig.build.json`: type-checks and emits `dist/` |
| `dev` | `tsx watch src/server.ts` |
| `start` | `node dist/server.js` |
| `db:generate` | `drizzle-kit generate` |
| `db:migrate` | `drizzle-kit migrate` |

## Conventions

- **TypeScript strict**, ES modules, no `any` (use `unknown` and narrow); no default exports.
- **Contracts first:** every route's params, query, body and response have a zod schema in `{feature}.schema.ts`; the TypeScript types come from `z.infer`, never declared a second time. Every schema is registered in the OpenAPI registry with the route, so the handoff document is complete. A schema the front reads by name (an entity, `ProblemDetails`) becomes an OpenAPI component with `.meta({ id: "Order" })`: `src/shared/openapi.ts` does not call `extendZodWithOpenApi`, so `.openapi(...)` and `registry.register(...)` fail at start-up.
- **Routes are thin:** guard, `validate(...)`, one service call, the status code and the response. No query, no business rule in a router.
- **Services** take the repository and the `Clock` as parameters (`createOrderService({ orders, clock })`); no import of the database client in a service. Time always through `clock.now()`, never `new Date()` or `Date.now()` in services or repositories.
- **Errors:** a service throws a typed `AppError` (`NotFoundError`, `ForbiddenError`, `ConflictError`, `BusinessRuleError` with a stable `code`); the error middleware turns it into a problem details response (`application/problem+json`, RFC 9457). Validation failures are `400` (a body that is not valid JSON too), missing entities `404`, scope violations `403`. Never `throw new Error(...)` for an expected case. Express 5 forwards rejected promises to the middleware: no `try`/`catch` in routers.
- **Authorization:** every router declares its guard, or says explicitly that it is public (an application without sign-in says so once, in `app.ts`). Data access filters by the caller's scope (tenant, owner) inside the service or repository, never in the router.
- **Persistence:** Drizzle query builder or relational queries, no raw SQL except a documented case (`sql` template, parameterised); select only the columns a response needs; no N+1 (a join or one `inArray` query). Writes that span several tables run in `db.transaction(...)`.
- **Naming:** camelCase in TypeScript, snake_case in the database (Drizzle `casing: "snake_case"`); booleans with the `is`/`has`/`can` prefix; identifiers in English.
- Comments explain why, never what.

## Database

| Item | Value |
|---|---|
| Engine | PostgreSQL: PGlite locally and in tests, a PostgreSQL server in deployment |
| Schema entry point | `src/db/schema.ts` |
| Drizzle config | `drizzle.config.ts` (`dialect: "postgresql"`, `driver: "pglite"` locally) |
| Migrations folder | `drizzle/` |
| Local database | `.data/pglite` (git-ignored) |
| Connection in deployment | `DATABASE_URL` |
| Listening address in deployment | `API_HOST` (`0.0.0.0` in a container; `127.0.0.1` by default) |
| Migration naming | `--name {snake_case_description}`; Drizzle prefixes the sequence number |

The `drizzle-migrations` skill reads this table.

## Testing

- **Vitest** for everything. Services with business rules get unit tests with an in-memory repository fake or the test database; routes get Supertest tests against `createApp` on an in-memory PGlite (see the table below). Names read as sentences: `it("returns 404 when the order does not exist")`; `// Arrange` / `// Act` / `// Assert` sections.
- Test data comes from the factories of `test/factories.ts` (`buildOrder(overrides)`), inserted through the repository or the seed helpers; never a hand-built row a factory can produce.
- The test clock is fixed (`testClock.set(...)`); a test never depends on the real time.

## API tests

| Item | Value |
|---|---|
| Setup | `test/setup.ts`: `createTestContext()` returns `{ app, db, clock, seed, written, code, settings, bugs, runs, launches, answerLaunch, resumes, answerResume, answerJobSession, stops, answerStop, screens, answerScreen, pushes, answerPush, usageReads, answerUsage, watch, reset, clearStatus, answerAlive }` (`seed.session`, `seed.project`, `seed.status` for Claude Code's status files, `seed.running` and `seed.transcript` for a session outside selo, `seed.raw` and `seed.rawStatus` for broken ones; `seed.pending`, `seed.remote` and `seed.answer` for the waits, the phone mode and an answer already there, and `written.answer`, `written.answerNames`, `written.remote`, `written.names` to read back what Selo Ops wrote into the export's folder; `code.repo`, `code.worktree`, `code.folder` make the folders a session runs in; `settings.write` and `settings.read` for Claude Code's user settings file, a temporary one; `seed.buildState` for the rebuild script's state file, a temporary one; `launches` records each session started, `answerLaunch` sets what the fake launcher answers; `resumes` records each session resumed with a reply, `answerResume` sets what its resume answers (the same session id by default); `answerJobSession` sets the session a job goes on in (`bug-monitor` BR-10; none by default); `stops` records each job id stopped, `answerStop` sets what the fake stopper answers; `screens` records each job id whose screen was read, `answerScreen` sets what the fake screen reader answers (an empty screen by default); `answerAlive` says whether a stopped process still exists (by default it ends with its status file); `pushes` records each web push sent, `answerPush` sets the push service's status code per endpoint, `transcriptions` records each dictation sent to the fake transcriber (its program, its model, the audio's size; its text is `FAKE_TRANSCRIPTION`), `usageReads()` counts the fake usage reader's reads and `answerUsage` sets what it answers (both windows null by default, sessions-live FR-104), `watch()` gives a fresh watch of the sessions whose `tick()` the test runs by hand) on an in-memory PGlite with the migrations applied; one context per file (`beforeAll`), `reset()` truncates every table in `beforeEach`; `createTestContext({ replyStopPoll })` shortens a reply's wait for a stopped process to end |
| HTTP client | Supertest: `request(app).post("/v1/orders").send(body)` |
| Factories | `test/factories.ts`, `build{Entity}(overrides)` |
| Database assertion | read back through `db` (Drizzle) after every write |
| Problem details type | `ProblemDetails` from `src/shared/errors.ts` |
| Reference tests | test/health/health.routes.test.ts |

The `write-api-tests` skill reads this table.

## Local run

- Prerequisites: Node 22, `npm ci`. Nothing else: the database is PGlite, created in `.data/pglite` on first start.
- First run and after every new migration: `npm run db:migrate`.
- Run: `/selo-flow:run api` (or `npm run dev`) → http://localhost:3000 on slot 0, the port + 10 per slot; the server reads `PORT`, and listens on `API_HOST`, `127.0.0.1` by default (the demo always on `127.0.0.1`): the sessions and file diffs never reach the local network. Every request's Host must be a loopback name, the machine's name or one of `SELO_OPS_ALLOWED_HOSTS` (comma-separated), and a non-GET's `Origin`, when present, too (`src/shared/hosts.ts`, `app` FR-14; the phone through Tailscale: `docs/phone-access.md`). The `serve` command applies the pending migrations first: a run starts it only when the API is not running, so PGlite's folder is free.
- PGlite allows one process per data folder (two writing to it lose rows or break it): `server.ts` binds the port first and exits on `EADDRINUSE`, so a second API on the same port never opens it (one on another port still would); stop the API before `npm run db:migrate` or `drizzle-kit studio`, and say so in the report.
- Reset the local database: stop the API, delete `.data/pglite`, `npm run db:migrate`.
- Demo: `npm run demo` → http://localhost:3101 (slot 0; `/selo-flow:run api — demo` on this worktree's slot), an in-memory database migrated and seeded by `src/seed/demo.ts` at each start; it never touches `.data/pglite`. `try` starts and stops it. A feature that adds a screen adds its demo rows to `seedDemo`.
- The ops export folder: `~/.claude/selo` (else `SELO_OPS_DIR`, else `CLAUDE_CONFIG_DIR/selo`), written by the selo plugin's hooks. Selo Ops writes two things there (`session` BR-32, BR-33, ops-export §9): `remote.json`, the phone mode and its delay `waitSeconds` (`settings` BR-06; read by `GET /v1/remote` for the header and by `/v1/settings`, saved by `PATCH /v1/settings` through `src/features/remote/`; `server.ts` also writes it on at start when it is absent, `turnOnWhenAbsent`, never `createApp`), to `remote.json.{pid}.tmp` then renamed, and `answers/{stamp}.json`, the answer to a wait of `pending/` (`POST /v1/sessions/{id}/waits/{stamp}/answer`, `sessions.waits.ts`), to `{stamp}.json.tmp` then renamed (`{stamp, release: true}` releases it: the hook then gives Claude Code's dialog) (the hook's sweep removes any `answers/*.json` without its pending file), only for a UUID stamp whose pending file its hook still holds. The demo writes the phone mode on and its waits (`src/seed/demo.waits.ts`).
- Claude Code's status files of running processes: `{CLAUDE_CONFIG_DIR or ~/.claude}/sessions/*.json`, read for what no session log nor the ops export holds: `hostSessionId`, the desktop app's `local_<uuid>` behind `claude://claude.ai/epitaxy/{id}`, and for a background session (`kind: "bg"`) its `jobId` and its `bridgeSessionId`, the Remote Control session behind `claude://claude.ai/code/{id}` (`session` BR-25; kept in `session_links` for the export's sessions, since the file goes with its process; a session Selo Ops launched is recorded there at once), and for the sessions outside selo: a live `pid` whose `sessionId` has no export file, with its transcript `{config dir}/projects/{folder}/{sessionId}.jsonl` (last 256 KB; its context size, `session` BR-45, read backwards up to 4 MB, as for the export's sessions) and its repository read from the folder's `.git`, no git process; and for a permission wait of any open session, whose transcript then names the tool to allow. The demo writes its own, in its temporary folder.
- A session's conversation (`GET /v1/sessions/{id}/conversation`, `session` BR-27, `sessions.conversation.ts`): the transcript of a session the server finds (the export's `transcriptPath`, else `{config dir}/projects/{rootKey}/{sessionId}.jsonl` or another case of that folder; outside selo, the one its process writes), never a path from the request; read backwards from its end in 64 KB chunks until 200 messages are whole (`before`: from an older page's offset), or forward from `from` for the refresh; both offsets checked as a line start of the file (else `400`); whole lines only (a last line being written waits for the next read), tool results never parsed. Tests use jsonl fixtures in a temporary folder; the demo seeds one session's transcript (`src/seed/demo.conversation.ts`).
- git, for the touched files' summary (`GET /v1/sessions/{id}/files`, `--raw --numstat` per recorded commit and against HEAD) and one touched file's diff (`GET /v1/sessions/{id}/diff`), both in `sessions.git.ts`: run read-only in the session's folder when the person asks, never on the poll, through `execFile` (no shell), literal pathspecs, no pager, external diff, textconv nor fsmonitor, no optional lock, a 5 s timeout and a capped output; only a touched file and a recorded hex sha reach it; git failing (timeout, missing) is a `502`, never a commit gone. One exception runs on the poll (`session` BR-46, `followRewrite`): for an open session in a worktree's folder, one `git log -n 500 --format=%h%x09%s HEAD`, cached 30 s per folder, to replace the listed commits a rebase rewrote by the branch's commit of the same subject; only hex shas are compared, git failing keeps the recorded shas (no `502`), and the two routes above keep the recorded shas.
- Claude Code's user settings file: `{CLAUDE_CONFIG_DIR or ~/.claude}/settings.json`, read when the « Réglages » window opens and written on its save (its `env` block's `SELO_` keys only). Tests and the demo use their own, in a temporary folder: never the person's.
- A new session (`POST /v1/projects/{id}/sessions`, `session` BR-24): `claude --bg --remote-control {name} --settings {"worktree":{"bgIsolation":"none"}} [--permission-mode auto] {command}` in a checkout the export lists for the project, through `CLAUDE_BIN`, no shell, awaited on the process's exit (30 s at most), only while « Lancer les sessions en CLI » is on (`app_settings`). Never `--session-id`: `--bg` ignores it and picks the id itself. The job id comes from the `backgrounded · {jobId}` line of stdout (hint lines follow it), the session id from `{CLAUDE_CONFIG_DIR or ~/.claude}/jobs/{jobId}/state.json`, read once at launch, the job id checked with `jobIdOf` before it reaches the path; only its `sessionId` is kept (and read again for the bug monitor's job on each tick: its `resumeSessionId`, the session the job goes on in after a `/clear`, `bug-monitor` BR-10): the file also holds the session's environment (`providerEnv`), never kept, logged nor served. The stop of a CLI session (`POST /v1/sessions/{id}/stop`, and `PUT /v1/sessions/{id}/archive` on an open CLI session, `session` BR-26): `claude stop {jobId}` the same way, the stop kept in `session_stops`, tied to the run. A reply to an idle CLI session (`POST /v1/sessions/{id}/reply`, `session` BR-28, BR-29): while a live `bg` status file names the session, `claude stop {jobId}` first, then its status files and the processes they named polled every 500 ms (20 s at most) until neither is left, and one more interval (Claude Code removes the status file before its process ends, and its daemon holds the session a moment after the process: a resume sent meanwhile starts a copy); then `claude --bg --resume {sessionId} {prompt}` in the session's folder, no other option (one makes Claude Code start a copy under a new id), the job's `state.json` read as a launch does: the same session id saves the new job id to `session_links`, another one is a copy (`502 reply_copy`); a resume that went removes the reply stops of `session_stops` (`isBeforeReply`), never a person's. Through `src/shared/claude.ts` too. A CLI session's screen (`GET /v1/sessions/{id}/screen`, `session` BR-34, `sessions.screen.ts`): `claude logs {jobId}` the same way, 5 s at most, its output's newest 64 KB, the job id of the live `bg` status file, else the one kept; the output rendered as plain text by `renderScreen`. Tests and the demo use a fake launcher, a fake stopper and a fake screen reader: never `claude`.
- Web push (`app` FR-15): `server.ts` (never `createApp`, never the demo) runs `app.pushWatch()`'s tick every 5 s over the same list as `GET /v1/sessions`, and pushes through `web-push` (`src/features/push/push.pusher.ts`) to the devices of `push_devices`, signed with the VAPID keys of `app_settings` (generated on first need, so they live and die with `.data/pglite`), a generic `mailto:` subject. Tests and the demo use a fake pusher: never a real push service. The same tick queues an orchestrator's children's states in `app_settings` (`orchestratorEvents`) and sends them through a reply's resume (`session` BR-41, BR-42, `src/features/sessions/sessions.orchestrators.ts`), not awaited by the tick. Before them it follows the dev agents (`dev-agent` BR-01 to BR-05, `src/features/sessions/sessions.devagents.ts`): `POST /v1/projects/{id}/dev-agent` returns the project's recorded one, else starts it through the launch (an orchestrator named « dev », its instructions `devAgentInstructionsOf`), kept in `app_settings`' `devAgents` (project id → session id and predecessors); the tick follows its `/clear` with the bug monitor's helpers (`successorMover`, `presenceOf`), its orchestrator record and queued events moved to the successor, and forgets it archived or missing two reads in a row; the orchestrator queue keeps its events while closed and ends its prompt with `DEV_AGENT_REMINDER`; a session of the project done on a worktree's branch still ahead of the base (`dev-agent` BR-07) queues it a landing event (`landing` on the event), once per session, `app_settings`' `devAgentLandings` holding the sessions already sent. Each project's agents (sessions-live FR-103, `bug-monitor` BR-12, `dev-agent` BR-06, `src/features/sessions/sessions.agents.ts`): `GET /v1/sessions` adds `agents` (each list project placed on its `/v1/projects` id by `projectIdsHolding`), `PUT /v1/projects/{id}/agents/{kind}` switches one off (its session stopped) or on (its stopped session resumed with `AGENT_RESUME_TITLE`, else started), `POST …/reset` starts a new one, then archives the old one; the switches live in `app_settings`' `disabledAgents` (project id → kinds off), read by the monitor's tick, `devAgents.open` and the orchestrator queue. It also runs the bug monitor (`bug-monitor` BR-01 to BR-04, `src/features/sessions/sessions.bugmonitor.ts`): while `app_settings`' `bugMonitor` and `cliLaunch` are on, one session started through the launch in this checkout (`bugMonitorState` holds its id, its « Job done » events not sent yet and the sessions it went on from after a `/clear`), sent its events through the same queue helpers as an orchestrator's, resumed closed too; after a `/clear` (BR-10, BR-11) the tick records the session its job goes on in (`currentSessionOf` of the launcher, on the job id of `session_links`) as the monitor, its name, children and link moved, and the reply path takes that successor before its first run (`runlessRootOf`, run id `no-run-yet`); its bug list is `.claude/local/bugs` of this checkout, else `BUGS_DIR` (tests and the demo use a temporary folder). The « Bugs » page reads it (`GET /v1/bugs`, `bugs` FR-01, `src/features/bugs/`) on each request, every `*.json` parsed, a bad one skipped, logged once and named in `skippedFiles`, a missing folder empty and one that cannot be read a `503 bugs_unreadable` (the folder as its detail); the answer also gives Selo Ops' own project (`seloOpsProject`: the export's project whose root is this checkout, `bugs` FR-05). `POST /v1/bugs/{id}/send` (no page calls it any more: « Bugs » launches every fix itself, `bugs` FR-05) and `PATCH /v1/bugs/{id}` (`bugs` FR-06) take a strict `{YYYYMMDD-HHmmss}-{n}` id found in the folder's listing (never a raw path) and rewrite the entry with `status` and `updatedAt` only (temporary file then renamed, its other keys kept); the send queues a fix request in `bugMonitorState` through the monitor's own store (`queueFix`), the entry restored when that write fails. A launch with a `bugId` (`POST /v1/projects/{id}/sessions`, `bugs` FR-05) checks the bug is open (`409 bug_not_open`) and the project Selo Ops' own (`422 bug_fix_elsewhere`) before starting, names the recorded monitor as its parent when the launch names none (`bug-monitor` BR-07), then sets it « lancé » and keeps its fix session in `app_settings`' `bugFixSessions` (`{bugId: {sessionId, title, launchedAt}}`, `bug-monitor` BR-09), served on the bug as `fixSession`. `DELETE /v1/bugs/{id}` (`bugs` FR-09) takes the same strict id and removes the entry's file and its `bugFixSessions` entry. `POST /v1/bugs/open-folder` (`bugs` FR-08) opens the bug list's folder through the injected `folderOpener` (`src/features/bugs/bugs.opener.ts`: `explorer.exe`, `open` or `xdg-open`, spawned detached on the folder alone, no shell, only a failed start an error since Explorer exits 1 on success), never a path from the request; a missing folder is a `409 bugs_folder_missing`, a failed start a `502 bugs_folder_open_failed`. The demo seeds one entry per status and a malformed file (`src/seed/demo.bugs.ts`), records one of its sessions as the monitor (never started), its root the demo's `selo-ops` project, « Moniteur de bugs » on and the CLI mode off; tests use `ctx.bugs` (`write`, `read`, `names`, `dir`; `opened` records each folder the fake opener opened, `answerOpen` sets the error it fails with); the demo's opener opens nothing.
- Dictation (`app` FR-19, `settings` BR-07, `src/features/dictation/`): `POST /v1/transcribe` takes the browser's 16 kHz mono WAV as the raw body (`audio/wav` only, 25 MB at most) and runs whisper.cpp's `whisper-cli` on it, the program and the ggml model of « Dictée » kept in `app_settings` (`whisperProgram`, `whisperModel`: full paths checked as existing files when saved and before each run), through `execFile` (no shell, hidden window, `-m {model} -f {wav} -l auto -nt -np -t {os.availableParallelism()}`, 5 min; a CUDA or Vulkan build of whisper.cpp is used just by pointing « Programme whisper.cpp » at its `whisper-cli`), the WAV a temporary file removed after the run; stdout trimmed is the text, stderr never in an answer; nothing of the audio is kept. Tests use a fake transcriber, and a fake `execFile` for the real one; the demo a fake transcriber and two empty files seeded as the paths: never whisper.cpp.
- The rebuild on landing's state (`app` FR-22, `src/features/builds/`): `GET /v1/builds/pending` reads `scripts/rebuild-dist.mjs`'s `.claude/local/rebuild-state.json` of this checkout (else `REBUILD_STATE_FILE`) on each request, its `pending` targets only; absent, unreadable or a malformed entry reads as nothing pending. The demo reads one only when `REBUILD_STATE_FILE` is set.
- The usage quotas (sessions-live FR-104, `src/features/usage/`): `GET /v1/usage` gives the 5-hour and weekly windows of Claude's undocumented `GET https://api.anthropic.com/api/oauth/usage` (`Authorization: Bearer {claudeAiOauth.accessToken}`, `anthropic-beta: oauth-2025-04-20`), the token read from `{CLAUDE_CONFIG_DIR or ~/.claude}/.credentials.json` on each call to Claude, never kept, refreshed, written, logged nor served; an expired `expiresAt`, a missing or unreadable file, a non-200, a network error or another shape reads as both windows null, never an error. The service asks Claude at most once a minute (`USAGE_CACHE_MS`, an unavailable answer kept as long, concurrent reads sharing the call). Tests use a fake reader (`answerUsage`, `usageReads`), and an injected `fetch` and credentials for the real one; the demo a fake with fixed shares: never Claude.

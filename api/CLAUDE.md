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
  serve: npm run dev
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
  seed/demo.testqueue.ts    the demo's « File de test »: one project per state, real git repositories
  seed/demo.instance.ts     the demo's projects with one instance of their app, its servers fake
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
    compress.ts             compressText: JSON and text answers of 1,400 bytes or more gzipped, a streamed one never (a new stream needs nothing)
    listen.ts               bindPort, bindLoopback (the phone's port) and lockDataDir: the port bound and the data folder locked before the database opens, so a second API stops
    openapi.ts              the OpenAPI registry and document builder
    reads.ts                the list and the export a page's polls share for 1 s, GETs alone: never changed by who reads them; a GET that writes reads `fresh`; nothing shared in the tests unless `sharedReadsMs` is given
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
- A test on a real repository starts from `initRepository(folder)` of `test/setup.ts`, an empty one made once per file and copied; one that needs more before each test makes it once with `createRepoTemplate(make)`. Git processes are what the suite waits for.
- `vitest.config.ts` gives every test process a temporary home (`HOME`, `USERPROFILE`, `CLAUDE_CONFIG_DIR`): the person's own `~/.claude.json` is out of reach, even through the default paths.
- What a page's polls cost: `node scripts/api-bench.mjs` at the root, on a copy of this machine's data (`--dist` twice compares two builds); it writes in its own temporary folder alone.
- A file stays under 60 s in the full suite: beyond, split it, what its parts share in a `{name}.fixture.ts` beside them. The demo is seeded once for the tests that only read it (`test/seed/demo.test.ts`), once per test for those that write (`demo.sessions.test.ts`, `demo.projects.test.ts`).
- `ctx.prerequisites` (`project` BR-67): what an added project needs, faked; `install(name)` makes a selo plugin installed and enabled in the temporary files (an add needs both, a rescan selo-feed), `answerClaude`, `answerGit`, `answerCommand` and `marketplaces` set the rest, `commands` records each `claude plugin …`.

## API tests

| Item | Value |
|---|---|
| Setup | `test/setup.ts`: `createTestContext()` returns `{ app, db, clock, seed, written, code, settings, trust, bugs, attachmentsDir, homeDir, runs, todoRuns, launches, answerLaunch, resumes, answerResume, answerJobSession, stops, answerStop, pushes, answerPush, usageReads, answerUsage, restarts, answerRestart, watch, restartedWatch, servers, serverKeeper, lifeReminders, vaultSync, testQueue, reset, clearStatus, answerAlive }` (`seed.session`, `seed.project`, `seed.status` for Claude Code's status files, `seed.running` and `seed.transcript` for a session outside selo, `seed.raw` and `seed.rawStatus` for broken ones; `seed.pending`, `seed.remote` and `seed.answer` for the waits, the phone mode and an answer already there, and `written.answer`, `written.answerNames`, `written.remote`, `written.names` to read back what Selo Ops wrote into the export's folder; `code.repo`, `code.worktree`, `code.folder` make the folders a session runs in; `settings.write` and `settings.read` for Claude Code's user settings file, a temporary one; `trust.write`, `trust.read` and `trust.names` for Claude Code's own configuration (`.claude.json`, `project` BR-65), a temporary one, absent until a test writes it, any launch then going, `trust.opened` and `trust.answerOpen` for the fake terminal; `seed.buildState` for the rebuild script's state file, `seed.installer` for a file of the installers' folder and `seed.appChangelog` for the app's changelog, temporary ones; `restarts()` counts the fake API restarter's restarts and `answerRestart` sets the error it fails with (none by default); `runs` and `todoRuns` hold the fake question runner's and to-do estimator's runs, each settled by the test (`resolve`, `reject`); `launches` records each session started, `answerLaunch` sets what the fake launcher answers; `resumes` records each session resumed with a reply, `answerResume` sets what its resume answers (the same session id by default); `answerJobSession` sets the session a job goes on in (`bug-monitor` BR-10; none by default); `stops` records each job id stopped, `answerStop` sets what the fake stopper answers; `answerAlive` says whether a stopped process still exists (by default it ends with its status file); `pushes` records each web push sent, `answerPush` sets the push service's status code per endpoint, `transcriptions` records each dictation sent to the fake transcriber (its program, its model, the audio's size; its text is `FAKE_TRANSCRIPTION`), `usageReads()` counts the fake usage reader's reads and `answerUsage` sets what it answers (both windows null by default, sessions-live FR-104), `watch()` gives a fresh watch of the sessions whose `tick()` the test runs by hand (in an event loop turn of its own, as the server's timer), `restartedWatch()` the watch of a second app on the same database and folders, as after a restart of Selo Ops, `attachmentsDir` the temporary attachments folder, emptied by `reset()`, `homeDir` a temporary home folder; `servers` the fake selo runner and machine of the servers page: `servers.manifest(root, manifest)` sets a checkout's manifest, `servers.starts`, `servers.stops` and `servers.kills` record each start, stop and take-over's kill, `answerStart` and `answerStop` set what they answer (a success by default), `servers.answer(port)` makes a port answer, `servers.free(port)` stops it and `servers.listen(process)` puts a process on one, `answerSeen` says whether a seen service runs; `serverKeeper.tick()` runs the servers keeper by hand; `testQueue.tick()` frees the worktrees waiting for their test (`project` BR-57) by hand; `lifeReminders.tick()` and `vaultSync.tick()` run LifeOS's reminders and its vault's sync by hand) on an in-memory PGlite with the migrations applied; one context per file (`beforeAll`), `reset()` truncates every table in `beforeEach`; `createTestContext({ replyStopPoll })` shortens a reply's wait for a stopped process to end; `createTestContext({ pushReach })` changes the pushes the API may do (`local-only` by default: `project-push.md`); `createTestContext({ withoutRestarter: true })` gives an API with no restarter, as when the desktop app did not start it |
| HTTP client | Supertest: `request(app).post("/v1/orders").send(body)` |
| Factories | `test/factories.ts`, `build{Entity}(overrides)` |
| Database assertion | read back through `db` (Drizzle) after every write |
| Problem details type | `ProblemDetails` from `src/shared/errors.ts` |
| Reference tests | test/health/health.routes.test.ts |

The `write-api-tests` skill reads this table.

## Local run

- Prerequisites: Node 22, `npm ci`. Nothing else: the database is PGlite, created in `.data/pglite` on first start.
- Migrations: the server applies the pending ones itself at start, once it holds the data folder; `npm run db:migrate` by hand only with every API on that folder stopped (the desktop app's « Build » included).
- Run: `/selo-flow:run api` (or `npm run dev`) → http://localhost:3000 on slot 0, the port + 10 per slot; the server reads `PORT`, and listens on `API_HOST`, `127.0.0.1` by default (the demo always on `127.0.0.1`): the sessions and file diffs never reach the local network. Every request's Host must be a loopback name, the machine's name or one of `SELO_OPS_ALLOWED_HOSTS` (comma-separated), and a non-GET's `Origin`, when present, too (`src/shared/hosts.ts`, `app` FR-14; the phone through Tailscale: `docs/phone-access.md`). `PHONE_PORT`, given by the desktop app's « Build » alone, is a second port of the same app, on `127.0.0.1` and `[::1]` whatever `API_HOST` (`desktop` BR-04); `runEnvOf` and `runEnv` keep it out of what Selo Ops starts, or a worktree's API would find it taken. The `serve` command is `npm run dev` alone: the server applies the pending migrations itself once it holds the data folder, never `drizzle-kit` on a folder another API may hold.
- PGlite allows one process per data folder (two writing to it lose rows or break it): `server.ts` binds the port first and exits on `EADDRINUSE`, then locks the folder (`lockDataDir`: a named pipe after the folder's path, freed by the OS however the process ends) and exits with code 75 when another live API holds it, whatever its port: the desktop app's API (port 3900 in « Build », `desktop` BR-03, or its dev API on 3902 in « Dev », BR-04) and this checkout's dev run on slot 0 share `api/.data/pglite`, so on the main checkout the dev API does not start while the desktop app runs (a worktree has its own folder). Stop the API before `npm run db:migrate` or `drizzle-kit studio`, and say so in the report.
- Reset the local database: stop every API on it (the desktop app's « Build » included), delete `.data/pglite`, start the API.
- Demo: `npm run demo` → http://localhost:3101 (slot 0; `/selo-flow:run api demo` on this worktree's slot), an in-memory database migrated and seeded by `src/seed/demo.ts` at each start; it never touches `.data/pglite`. `try` starts and stops it. A feature that adds a screen adds its demo rows to `seedDemo`.
- Per-feature notes: `.claude/rules/api/*.md`, one file per feature, each loaded with the files it covers; read the one of the feature you change. A new per-feature note goes in the matching file, or in a new one with its `paths:`, never here.

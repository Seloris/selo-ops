// Measures what a page's polls cost the API: a page's own requests sent together every 5 s, the server's loops beside, on a
// copy of this machine's export and transcripts, in a temporary folder removed at the end (by the next run when this one is killed).
//   node scripts/api-bench.mjs [--dist {folder}]... [--page session|dashboard] [--rounds {n}]
// `--dist`: a build of the API to measure (`api/dist` by default); several are measured one after the other on the same
// copy, each from the same database. Prints, per build and page, the wait of a `/health` sent with the polls, the time
// until the last poll is answered, the CPU and the weight. Numbers only, never a path or a title.
//
// The database is a fresh one: the live one takes one process at a time (`api/CLAUDE.md`). The ended sessions are archived
// in it at their last write. So no dev agent, ticket step nor launch of Selo Ops is in the measure.
// The API is the built one under `api-bench-guard.mjs`: it writes in the copy alone. It runs outside any checkout, so the
// loops `server.ts` keeps for the base checkout (cleanup, landings, test queue) do not start; the others do.
import { spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync, copyFileSync } from 'node:fs'
import http from 'node:http'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const ROOT = resolve(fileURLToPath(import.meta.url), '../..')
const EVERY_MS = 5000
// The first ones read every transcript whole.
const WARM_ROUNDS = 3

// ---------- pure functions ----------

export function statsOf(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const at = (share) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]
  return { median: Math.round(at(0.5)), p90: Math.round(at(0.9)), max: Math.round(sorted.at(-1)) }
}

// The 5 s polls of a page, the shell's included (`web/src/**/data/*.ts`, `refetchInterval`): « Sessions live » with a
// session open, and « Dashboard Projet ». Those of 30 s and more are left out.
export function pollsOf(page, { project, session, from }) {
  const p = `/v1/projects/${encodeURIComponent(project)}`
  const shell = ['/v1/builds/pending', '/v1/remote', '/v1/notifications', '/v1/notify', '/v1/sessions', '/v1/projects']
  if (page === 'dashboard') return [...shell, `${p}/landings`, `${p}/tickets`, `${p}/qa-runs`, `${p}/ideas`, `${p}/todos`, `${p}/file?path=${encodeURIComponent('.planning/changelog.md')}`]
  const s = `/v1/sessions/${session}`
  return [...shell, '/v1/bugs', s, `${s}/conversation?from=${from}`, `${s}/queue`, `${p}/landings`, `${p}/tickets`, `${p}/tickets?status=archived`]
}

// ---------- the copy ----------

const readJson = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null } }
const jsonIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [])

function copyData(claude, ops, temp) {
  const config = join(temp, 'claude')
  const copyTranscript = (path) => {
    const to = join(config, 'projects', basename(dirname(path)), basename(path))
    if (!existsSync(path) || existsSync(to)) return to
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(path, to)
    const { atime, mtime } = statSync(path)
    utimesSync(to, atime, mtime)
    return to
  }
  mkdirSync(join(config, 'plugins'), { recursive: true })
  cpSync(ops, join(config, 'selo'), { recursive: true, preserveTimestamps: true })
  const dir = join(config, 'selo', 'sessions')
  const sessions = jsonIn(dir).flatMap((name) => {
    const file = readJson(join(dir, name))
    if (file === null) return []
    if (file.transcriptPath != null) writeFileSync(join(dir, name), JSON.stringify({ ...file, transcriptPath: copyTranscript(file.transcriptPath) }))
    return [file]
  })
  mkdirSync(join(config, 'sessions'))
  const running = jsonIn(join(claude, 'sessions')).flatMap((name) => {
    copyFileSync(join(claude, 'sessions', name), join(config, 'sessions', name))
    return readJson(join(claude, 'sessions', name))?.sessionId ?? []
  })
  for (const folder of readdirSync(join(claude, 'projects'))) for (const id of running) {
    const path = join(claude, 'projects', folder, `${id}.jsonl`)
    if (existsSync(path)) copyTranscript(path)
  }
  for (const name of ['settings.json', 'plugins/installed_plugins.json']) if (existsSync(join(claude, name))) copyFileSync(join(claude, name), join(config, name))
  return { config, sessions }
}

// The build outside any checkout, beside the migrations and the packages it needs.
function layBuild(dist, app) {
  mkdirSync(join(app, 'api'), { recursive: true })
  cpSync(dist, join(app, 'api', 'dist'), { recursive: true })
  cpSync(join(ROOT, 'api', 'drizzle'), join(app, 'api', 'drizzle'), { recursive: true })
  writeFileSync(join(app, 'api', 'package.json'), '{"type":"module"}')
  symlinkSync(join(ROOT, 'api', 'node_modules'), join(app, 'api', 'node_modules'), 'junction')
}

async function seedDatabase(app, folder, sessions) {
  const { openDatabase, migrateDatabase } = await import(pathToFileURL(join(app, 'api', 'dist', 'db', 'client.js')).href)
  mkdirSync(dirname(folder), { recursive: true })
  const db = openDatabase(folder)
  const from = process.cwd()
  process.chdir(join(app, 'api'))
  try {
    await migrateDatabase(db)
  } finally {
    // Never left inside the folder to remove.
    process.chdir(from)
  }
  for (const s of sessions) {
    const run = s.current ?? s.runs?.find((r) => !r.agentId)
    if (s.status === 'ended' && run) await db.$client.query('insert into session_archives (session_id, run_id, archived_at) values ($1, $2, $3) on conflict do nothing', [s.sessionId, run.id, s.writtenAt])
  }
  await db.$client.close()
}

// The junctions first, alone: the removal of the folder never goes through one.
function removeCopy(temp) {
  for (const name of readdirSync(temp).filter((n) => /^app-\d+$/.test(n))) {
    const link = join(temp, name, 'api', 'node_modules')
    if (existsSync(link)) unlinkSync(link)
  }
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

const isAlive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return e.code === 'EPERM' } }

// The copies left by killed benches: their process gone, or a day old (no pid written, or one another program took since).
// Returns why the ones it could not remove are still there.
export function sweepDead(folder) {
  return readdirSync(folder).filter((n) => /^api-bench-[A-Za-z0-9]{6}$/.test(n)).flatMap((name) => {
    const temp = join(folder, name)
    try {
      const pid = existsSync(join(temp, 'pid')) ? Number(readFileSync(join(temp, 'pid'), 'utf8')) : 0
      const isOld = Date.now() - statSync(temp).mtimeMs > 24 * 3600_000
      if (isOld || (pid > 0 && !isAlive(pid))) removeCopy(temp)
      return []
    } catch (e) {
      return [`${name}: ${e.message}`]
    }
  })
}

// ---------- the API ----------

const freePort = () => new Promise((done, fail) => {
  const server = createServer().once('error', fail)
  server.listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => done(port)) })
})

async function startApi(app, config, place, temp) {
  const port = await freePort()
  const kept = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(SELO|CLAUDE|ANTHROPIC|NODE_)/i.test(name)))
  const env = {
    ...kept, PORT: String(port), API_HOST: '127.0.0.1', PGLITE_DIR: join(place, 'data', 'pglite'), SELO_OPS_DIR: join(place, 'selo'), CLAUDE_CONFIG_DIR: config, CLAUDE_BIN: 'refused-by-api-bench',
    API_BENCH_GUARD: '1', GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', TEMP: temp, TMP: temp,
  }
  const flags = ['--permission', '--allow-fs-read=*', `--allow-fs-write=${temp}`, '--allow-child-process', '--allow-net']
  const child = spawn(process.execPath, [...flags, '--import', new URL('api-bench-guard.mjs', import.meta.url).href, 'dist/server.js'], { cwd: join(app, 'api'), env, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true })
  let errors = ''
  child.stderr.on('data', (chunk) => { errors = (errors + chunk).slice(-4000) })
  const ended = new Promise((done) => child.once('exit', done))
  const cpu = () => new Promise((done) => { child.once('message', (m) => done((m.cpu.user + m.cpu.system) / 1000)); child.send('cpu') })
  return { port, cpu, child, errors: () => errors, stop: async () => { child.kill(); await ended } }
}

// A browser's six connections: `/health`, asked last, waits for one as it does in the page.
function clientOf(port) {
  const agent = new http.Agent({ keepAlive: true, maxSockets: 6 })
  return (path) => new Promise((done, fail) => {
    const start = performance.now()
    http.get({ host: '127.0.0.1', port, path, agent }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c)).on('end', () => done({ status: res.statusCode, ms: performance.now() - start, body: Buffer.concat(chunks) })).on('error', fail)
    }).on('error', fail)
  })
}

async function measure(api, page, rounds, sessions) {
  const get = clientOf(api.port)
  for (let i = 0; i < 600; i += 1) {
    if (api.child.exitCode !== null) throw new Error(`the API stopped: ${api.errors()}`)
    if (await get('/health').then((r) => r.status === 200, () => false)) break
    await sleep(200)
  }
  const jsonOf = async (path) => JSON.parse((await get(path)).body)
  // The project with the most sessions, its session written last.
  const list = (await jsonOf('/v1/sessions')).sessions
  const { projects } = await jsonOf('/v1/projects')
  const norm = (path) => path.replace(/\\/g, '/').toLowerCase()
  const inside = (p) => sessions.filter((s) => norm(s.root).startsWith(norm(p.root)))
  const most = projects.sort((a, b) => inside(b).length - inside(a).length)[0]
  const project = most.id
  const own = new Set(inside(most).map((s) => s.sessionId))
  const written = new Map(sessions.map((s) => [s.sessionId, Date.parse(s.writtenAt)]))
  const session = list.map((s) => s.id).filter((id) => own.has(id)).sort((a, b) => written.get(b) - written.get(a))[0]
  const from = (await jsonOf(`/v1/sessions/${session}/conversation`)).before ?? 0
  const paths = pollsOf(page, { project, session, from })

  const waits = []
  const lasts = []
  const failed = new Map()
  let weight = 0
  let cpuStart = 0
  let start = 0
  for (let i = 0; i < WARM_ROUNDS + rounds; i += 1) {
    if (i === WARM_ROUNDS) [cpuStart, start] = [await api.cpu(), performance.now()]
    const at = performance.now()
    const polls = paths.map((path) => get(path))
    const health = get('/health')
    const answers = await Promise.all(polls)
    if (i >= WARM_ROUNDS) {
      waits.push((await health).ms)
      lasts.push(performance.now() - at)
      weight += answers.reduce((n, a) => n + a.body.length, 0)
      answers.forEach((a, k) => { if (a.status !== 200) failed.set(paths[k].replace(encodeURIComponent(project), '{project}').replace(session, '{session}'), a.status) })
    }
    await sleep(Math.max(0, EVERY_MS - (performance.now() - at)))
  }
  const cpu = ((await api.cpu()) - cpuStart) / (performance.now() - start)
  return { page, polls: paths.length, health: statsOf(waits), last: statsOf(lasts), cpu: Math.round(cpu * 1000) / 10, kb: Math.round(weight / rounds / 1024), failed: [...failed] }
}

// ---------- the run ----------

async function main() {
  const { values } = parseArgs({ options: { dist: { type: 'string', multiple: true, default: [join(ROOT, 'api', 'dist')] }, page: { type: 'string', multiple: true, default: ['session', 'dashboard'] }, rounds: { type: 'string', default: '24' } } })
  const claude = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  const folder = realpathSync.native(tmpdir())
  const leftBehind = (why) => console.error(`a copy of this machine's transcripts was not removed, delete it: ${why}`)
  for (const why of sweepDead(folder)) leftBehind(why)
  const temp = mkdtempSync(join(folder, 'api-bench-'))
  writeFileSync(join(temp, 'pid'), String(process.pid))
  const apps = values.dist.map((dist, i) => ({ dist: resolve(dist), app: join(temp, `app-${i}`) }))
  let api = null
  const clean = async () => {
    await api?.stop()
    try {
      removeCopy(temp)
    } catch (e) {
      leftBehind(`${temp}: ${e.message}`)
      process.exitCode = 1
    }
  }
  process.once('SIGINT', () => void clean().finally(() => process.exit(130)))
  try {
    const { config, sessions } = copyData(claude, process.env.SELO_OPS_DIR || join(claude, 'selo'), temp)
    console.log(`${sessions.length} sessions copied; database: a fresh one, the ended sessions archived`)
    for (const [i, { dist, app }] of apps.entries()) {
      layBuild(dist, app)
      for (const page of values.page) {
        // The same start for each: what an API writes in the export's copy stays its own.
        const place = join(temp, `run-${i}-${page}`)
        cpSync(join(config, 'selo'), join(place, 'selo'), { recursive: true, preserveTimestamps: true })
        await seedDatabase(app, join(place, 'data', 'pglite'), sessions)
        api = await startApi(app, config, place, temp)
        const r = await measure(api, page, Number(values.rounds), sessions)
        await api.stop()
        api = null
        const line = ({ median, p90, max }) => `${median} ms (p90 ${p90}, max ${max})`
        console.log(`build ${i + 1} · ${r.page} · ${r.polls} polls · /health ${line(r.health)} · last answer ${line(r.last)} · CPU ${r.cpu} % · ${r.kb} KB a round`)
        for (const [path, status] of r.failed) console.log(`  ${status} ${path}`)
      }
    }
  } finally {
    await clean()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main()

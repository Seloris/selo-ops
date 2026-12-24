// Measures the process of the agents on this machine's last days, beside the figures found before the « fluid process »
// work (.planning/blueprints/2026-12-23-fluid-process.md): waits, landings, suites, first requests, dev agents' wakes.
//   node scripts/flow-measure.mjs [--since {date}] [--until {date}]     a day or a date-time, local; the last 3 days by default
// Read-only: the ops export, Claude Code's transcripts (streamed line by line) and Selo Ops' GET routes (`SELO_OPS_URL`).
// It prints figures alone, never a prompt's text, a name, a path nor an id, in an error either. What cannot be read
// prints « not measured ».
//
// A « work » is a fastlane, or a blueprint and its build: from its prompt to its first done footer with a commit, in one
// session, the landing sessions left out. The minutes of its suites and polls are the time during which at least one such
// call of its session or subagents was open.
import { createReadStream, existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { medianOf } from './prompt-measure.mjs'

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const LONG_WAIT = 10
const LANES = new Set(['fastlane', 'blueprint', 'build', 'pilot'])
// « Land the worktree … », then selo's own « pilot land … », whose run gives its arguments alone.
const LANDING = /^land\s/i
// The prompts Selo Ops wakes a dev agent with (api `sessions.orchestrators.ts`, `launches.prompt.ts`).
const WAKE = 'Selo Ops : du nouveau dans tes sessions enfants'
const IS_DEV_AGENT = /you are this project's dev agent/i
// What only reads: a wake with nothing else asked no agent.
const READING = new Set(['ToolSearch', 'Read', 'Grep', 'Glob'])
const READING_TOOL = /__(list_\w+|read_\w+)$/
// The roles printed by their name; any other agent is a name of someone's own.
const ROLES = ['general-purpose', 'implementer', 'planner', 'tester', 'reviewer', 'runner', 'Explore']

// ---------- pure functions ----------

export const roleOf = (agentType) => {
  const name = String(agentType ?? '').replace(/^selo-flow:/, '')
  return ROLES.includes(name) ? name : 'other'
}

const RUNNER = /^(?:npx\s+(?:--\S+\s+)*|npm\s.*?\bexec\s+--\s+)?(vitest|playwright test|node\s.*--test|npm\s+(?:--prefix\s+\S+\s+)?(?:run\s+)?test\b|dotnet test|cargo test|pytest)/
const WRAPPER = /^(?:["'(]|env\s+-C\s+\S+\s+|timeout\s+\S+\s+|node\s+["']?(?:\$\{?\w+\}?|[^\s"']*quiet\.mjs)["']?(?:\s+--(?:detach|again|timeout\s+\d+))*\s+|"?\$\w+"?\s+(?=npx|npm|node|dotnet|cargo)|[A-Z_]+=\S*\s+)/

// `suite`, a component's whole suite; `targeted`, some of its tests; `poll`, a wait for a command; null, anything else.
export function kindOf(command) {
  const lines = command.replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\s*\1\b/g, '').replace(/\d?>>?\s*(&\d|[^\s;&|]+)/g, '')
  let kind = null
  for (const part of lines.split(/&&|\|\||[;\n|]/)) {
    let text = part.trim().replace(/^(do|then)\s+/, '')
    while (WRAPPER.test(text)) text = text.replace(WRAPPER, '')
    const runner = RUNNER.exec(text)?.[1]
    if (runner === undefined) continue
    if (isTargeted(runner, text)) kind ??= 'targeted'
    else return 'suite'
  }
  if (kind !== null) return kind
  return /\bsleep\s+[\d$]|\bStart-Sleep\b|quiet\.mjs["']?\s+--wait\b/.test(lines) ? 'poll' : null
}

function isTargeted(runner, text) {
  if (/\s(-t|--testNamePattern|--test-name-pattern|--filter|-k|--grep|-g)\b/.test(text)) return true
  const words = text.split(/\s+/).map((w) => w.replace(/^["']+|["']+$/g, '')).filter((w) => w !== '')
  const isFile = (w) => /[\\/]|\.(test|spec)\b/.test(w)
  // node's own suite is a glob; the others' is no file at all.
  if (/^node\s/.test(runner)) return !words.some((w) => w.includes('*'))
  const after = words.slice(words.findIndex((w) => w === 'test' || w === 'vitest' || w === 'pytest') + 1)
  if (/^(dotnet|playwright)/.test(runner)) return after.some((w) => /\.(test|spec)\b/.test(w))
  return after.some((w, i) => !w.startsWith('-') && w !== 'run' && (isFile(w) || !(after[i - 1] ?? '').startsWith('--')))
}

// The time covered by at least one of the spans, inside a window.
export function coveredMs(spans, from, to) {
  let total = 0
  let end = from
  for (const s of [...spans].sort((a, b) => a.from - b.from)) {
    const start = Math.max(s.from, end)
    const stop = Math.min(s.to, to)
    if (stop > start) total += stop - start
    end = Math.max(end, stop)
  }
  return total
}

// A run's « Job done »: when its trail first says so after its last commit, else its last write.
const doneAtOf = (run) => {
  if (run.phase !== 'job-done' && !(run.recap?.commits?.length > 0)) return null
  const lastCommit = Math.max(0, ...(run.commits ?? []).map((c) => Date.parse(c.at)).filter(Number.isFinite))
  const done = (run.trail ?? []).find((t) => t.phase === 'job-done' && Date.parse(t.at) >= lastCommit)
  return Date.parse(done?.at ?? run.updatedAt)
}
const isCommitted = (run) => run.recap?.commits?.length > 0 || run.commits?.length > 0

// The works of a session's export file, each `{ kind, from, to }`, `to` null while its commit is still to come.
export function worksOf(file) {
  const runs = [...(file.runs ?? [])].sort((a, b) => Date.parse(a.since) - Date.parse(b.since))
  const works = []
  let open = null
  for (const run of runs) {
    if (LANDING.test(run.request ?? '')) continue
    if (run.agentId != null) {
      if (open !== null && ['blueprint', 'build'].includes(run.lane)) open.kind = 'blueprint'
      continue
    }
    if (open === null) {
      if (!LANES.has(run.lane)) continue
      open = { kind: 'fastlane', from: Date.parse(run.since), to: null }
      works.push(open)
    }
    if (['blueprint', 'build'].includes(run.skill)) open.kind = 'blueprint'
    const isPlanOnly = run.skill === 'blueprint' || run.lane === 'blueprint'
    const doneAt = isCommitted(run) && !isPlanOnly ? doneAtOf(run) : null
    if (doneAt === null) continue
    open.to = doneAt
    // Its subagents' runs start before its end and are sorted after it.
    const own = runs.filter((r) => r.agentId != null && Date.parse(r.since) >= open.from && Date.parse(r.since) <= doneAt)
    if (own.some((r) => ['blueprint', 'build'].includes(r.lane))) open.kind = 'blueprint'
    open = null
  }
  return works
}

// From a ticket's launch to the first session that takes it; null while none did.
export function launchWaitOf(ticket) {
  const launched = ticket.history.find((h) => h.kind === 'launched')
  if (launched === undefined) return null
  const at = Date.parse(launched.at)
  const session = ticket.history.find((h) => h.kind === 'session' && Date.parse(h.at) >= at)
  return { at, minutes: session === undefined ? null : (Date.parse(session.at) - at) / MINUTE }
}

// ---------- reading ----------

const readJson = (path) => { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null } }
const namesIn = (dir, end) => { try { return readdirSync(dir).filter((f) => f.endsWith(end)) } catch { return null } }
const textOf = (content) => (typeof content === 'string' ? content : Array.isArray(content) ? content.filter((b) => b.type === 'text').map((b) => b.text).join('\n') : '')

// What a transcript says, its text dropped as it is read; null when it cannot be read.
export async function readTranscript(path) {
  const calls = new Map()
  const wakes = []
  let first = null
  let isDevAgent = false
  let wake = null
  try {
    for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
      if (!line.includes('"type":"assistant"') && !line.includes('"type":"user"')) continue
      let entry
      try { entry = JSON.parse(line) } catch { continue }
      const at = Date.parse(entry.timestamp)
      const content = entry.message?.content
      if (entry.type === 'user') {
        const results = Array.isArray(content) ? content.filter((b) => b.type === 'tool_result') : []
        for (const b of results) {
          const call = calls.get(b.tool_use_id)
          if (call !== undefined) call.to ??= at
        }
        const text = textOf(content)
        if (results.length > 0 || entry.isMeta === true || text === '') continue
        if (IS_DEV_AGENT.test(text)) isDevAgent = true
        wake = null
        if (!text.startsWith(WAKE)) continue
        const states = [...text.matchAll(/^\d+\. Child .* · state ([a-z-]+)$/gm)].map((m) => m[1])
        const hasWork = /^\d+\. Work |^ {3}(Chained after|Held behind) /m.test(text)
        wake = { at, isWaitOnly: !hasWork && states.length > 0 && states.every((s) => s.startsWith('awaiting-')), hasAction: false }
        wakes.push(wake)
      } else if (entry.type === 'assistant') {
        const u = entry.message?.usage
        const size = (u?.input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0)
        if (size > 0) first ??= { at, tokens: size }
        for (const b of Array.isArray(content) ? content : []) {
          if (b.type !== 'tool_use' || calls.has(b.id)) continue
          const kind = b.name === 'Monitor' || b.name === 'TaskOutput' ? 'poll' : typeof b.input?.command === 'string' ? kindOf(b.input.command) : null
          // A call that measures nothing is kept by its id alone: a resumed session writes some twice.
          calls.set(b.id, { kind, from: at, to: null })
          if (wake !== null && !READING.has(b.name) && !READING_TOOL.test(b.name)) wake.hasAction = true
        }
      }
    }
  } catch {
    return null
  }
  return { first, isDevAgent, wakes, calls: [...calls.values()].filter((c) => c.kind !== null) }
}

const isIn = (at, { from, to }) => at >= from && at < to

async function measureSessions(ops, period) {
  const names = namesIn(join(ops, 'sessions'), '.json')
  if (names === null) return null
  const found = { sessions: 0, subagents: 0, unread: 0, works: [], first: {}, devAgents: 0, wakes: [] }
  const addFirst = (role, first) => { if (first !== null && isIn(first.at, period)) (found.first[role] ??= []).push(first.tokens) }
  for (const name of names) {
    const file = readJson(join(ops, 'sessions', name))
    if (file === null) { found.unread += 1; continue }
    if (file.selo !== true || Date.parse(file.writtenAt) < period.from || Date.parse(file.startedAt) >= period.to) continue
    const main = typeof file.transcriptPath === 'string' ? await readTranscript(file.transcriptPath) : null
    if (main === null) { found.unread += 1; continue }
    found.sessions += 1
    const calls = [...main.calls]
    const dir = join(file.transcriptPath.replace(/\.jsonl$/, ''), 'subagents')
    for (const sub of namesIn(dir, '.jsonl') ?? []) {
      const agent = await readTranscript(join(dir, sub))
      if (agent === null) { found.unread += 1; continue }
      if (agent.first !== null && isIn(agent.first.at, period)) found.subagents += 1
      addFirst(roleOf(readJson(join(dir, sub.replace(/\.jsonl$/, '.meta.json')))?.agentType), agent.first)
      calls.push(...agent.calls)
    }
    if (main.isDevAgent) {
      addFirst('dev agent', main.first)
      const wakes = main.wakes.filter((w) => isIn(w.at, period))
      if (wakes.length > 0) found.devAgents += 1
      found.wakes.push(...wakes)
    }
    for (const work of worksOf(file)) {
      if (work.to === null || !isIn(work.from, period) || work.to >= period.to) continue
      const own = calls.filter((c) => c.from >= work.from && c.from < work.to)
      const minutesOf = (kinds) => coveredMs(own.filter((c) => c.to !== null && kinds.includes(c.kind)), work.from, work.to) / MINUTE
      found.works.push({
        kind: work.kind,
        minutes: (work.to - work.from) / MINUTE,
        waiting: minutesOf(['suite', 'targeted', 'poll']),
        polling: minutesOf(['poll']),
        suites: own.filter((c) => c.kind === 'suite').length,
        polls: own.filter((c) => c.kind === 'poll').length,
      })
    }
  }
  return found
}

async function measureLaunches(get, period) {
  const projects = (await get('/v1/projects'))?.projects
  if (!Array.isArray(projects)) return null
  const waits = []
  for (const { id } of projects) {
    for (const query of ['', '?status=archived']) {
      const tickets = (await get(`/v1/projects/${encodeURIComponent(id)}/tickets${query}`))?.tickets
      if (!Array.isArray(tickets)) return null
      waits.push(...tickets.map(launchWaitOf).filter((w) => w !== null && isIn(w.at, period)))
    }
  }
  return waits
}

// Every landing session, and each work one of them merged: from its session's « Job done » to its commit.
async function measureLandings(get, ops, period) {
  const lists = [(await get('/v1/sessions'))?.sessions, (await get('/v1/sessions/archived'))?.sessions]
  if (!lists.every(Array.isArray)) return null
  const landings = [...new Map(lists.flat().filter((s) => s.isLanding === true).map((s) => [s.id, s])).values()].filter((s) => isIn(Date.parse(s.createdAt), period))
  landings.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  // A worktree's name serves again for a later work: its count closes with each merge.
  const open = new Map()
  const tries = []
  const works = []
  for (const landing of landings) {
    for (const work of landing.landingWorks ?? []) {
      const key = `${landing.projectId} ${work.worktree}`
      const count = (open.get(key) ?? 0) + 1
      open.set(key, count)
      if (work.step === 'merged') {
        open.delete(key)
        tries.push(count)
      }
      if (work.step !== 'merged' || work.commit?.at == null || work.sessionId === null) continue
      const startedAt = Date.parse(landing.createdAt)
      const ends = (readJson(join(ops, 'sessions', `${work.sessionId}.json`))?.runs ?? [])
        .filter((r) => r.agentId == null && r.recap?.commits?.length > 0)
        .map(doneAtOf)
        .filter((at) => at !== null && at <= startedAt)
      if (ends.length === 0) continue
      const finishedAt = Math.max(...ends)
      works.push({ toLanding: (startedAt - finishedAt) / MINUTE, toLanded: (Date.parse(work.commit.at) - finishedAt) / MINUTE })
    }
  }
  return { sessions: landings.length, tries: [...tries, ...open.values()], works }
}

export async function measure({ ops, get, period }) {
  return { sessions: await measureSessions(ops, period), launches: await measureLaunches(get, period), landings: await measureLandings(get, ops, period) }
}

// ---------- the table ----------

const NOT_MEASURED = 'not measured'
const number = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US')
const sum = (values) => values.reduce((n, v) => n + v, 0)
const percent = (part, whole) => (whole === 0 ? 'none' : `${String(Math.round((100 * part) / whole))} %`)
const medianText = (values, unit) => (values.length === 0 ? 'none' : `${number(medianOf(values))}${unit} (${String(values.length)})`)
const tokensText = (values = []) => (values.length === 0 ? 'none' : `${number(medianOf(values) / 1000)} k (${String(values.length)})`)

// Each figure, what the analysis found (2026-12-20 to 2026-12-23; « - »: it gave none), what was read now.
export function rowsOf({ sessions, launches, landings }) {
  const of = (source, text) => (source === null ? NOT_MEASURED : text(source))
  const started = launches?.filter((w) => w.minutes !== null).map((w) => w.minutes) ?? []
  const long = started.filter((m) => m > LONG_WAIT)
  const works = sessions?.works ?? []
  const total = sum(works.map((w) => w.minutes))
  const suitesOf = (kind) => medianText(works.filter((w) => w.kind === kind).map((w) => w.suites), '')
  const wakes = sessions?.wakes ?? []
  const waits = wakes.filter((w) => w.isWaitOnly)
  const idle = (list) => list.filter((w) => !w.hasAction).length
  const role = (name) => of(sessions, (s) => tokensText(s.first[name]))
  return [
    ['Launched to started'],
    ['launches that waited over 10 min', '12 of 43', of(launches, (l) => `${String(long.length)} of ${String(l.length)}`)],
    ['  their minutes, in all', '3,284', of(launches, () => number(sum(long)))],
    ['  the longest, min', '561', of(launches, () => (started.length === 0 ? 'none' : number(Math.max(...started))))],
    ['  not started yet', '-', of(launches, (l) => String(l.length - started.length))],
    ['Finished to landed'],
    ['finished to its landing session, median min', '29', of(landings, (l) => medianText(l.works.map((w) => w.toLanding), ''))],
    ['finished to landed, median min', '-', of(landings, (l) => medianText(l.works.map((w) => w.toLanded), ''))],
    ['landing sessions', '36', of(landings, (l) => String(l.sessions))],
    ['  per work, mean', '-', of(landings, (l) => (l.tries.length === 0 ? 'none' : number(sum(l.tries) / l.tries.length)))],
    ['  for one work, at most', '5', of(landings, (l) => (l.tries.length === 0 ? 'none' : String(Math.max(...l.tries))))],
    ['Works'],
    ['works', '54', of(sessions, () => String(works.length))],
    ['  their minutes', '1,998', of(sessions, () => number(total))],
    ['suites, targeted tests and polls, min', '599', of(sessions, () => number(sum(works.map((w) => w.waiting))))],
    ['  share of the works', '30 %', of(sessions, () => percent(sum(works.map((w) => w.waiting)), total))],
    ['  polls alone', '-', of(sessions, () => percent(sum(works.map((w) => w.polling)), total))],
    ['polling calls', '126', of(sessions, () => String(sum(works.map((w) => w.polls))))],
    ['full suites per blueprint, median', '5', of(sessions, () => suitesOf('blueprint'))],
    ['full suites per fastlane, median', '2', of(sessions, () => suitesOf('fastlane'))],
    ['First request, median tokens'],
    ...['general-purpose', 'implementer', 'planner', 'tester', 'reviewer', 'runner', 'Explore', 'other', 'dev agent'].map((name) => [name, { 'general-purpose': '38 k', reviewer: '15 k' }[name] ?? '-', role(name)]),
    ['Dev agents'],
    ['wakes', '142', of(sessions, () => String(wakes.length))],
    ['  with an action', '-', of(sessions, () => String(wakes.length - idle(wakes)))],
    ['  without', '-', of(sessions, () => String(idle(wakes)))],
    ['wakes for a child that waits', '19', of(sessions, () => String(waits.length))],
    ['  without an action', '18', of(sessions, () => String(idle(waits)))],
    ['dev agents woken', '18', of(sessions, (s) => String(s.devAgents))],
    ['Read'],
    ['main sessions', '153', of(sessions, (s) => String(s.sessions))],
    ['subagents', '299', of(sessions, (s) => String(s.subagents))],
    ['files that could not be read', '-', of(sessions, (s) => String(s.unread))],
  ]
}

export function render(rows) {
  const width = Math.max(...rows.map((r) => r[0].length)) + 2
  return [`${''.padEnd(width)}${'before'.padStart(10)}  now`, ...rows.map(([label, before, now]) => (before === undefined ? `\n${label}` : `${label.padEnd(width)}${before.padStart(10)}  ${now}`))].join('\n')
}

// A day is the person's own: midnight here, not in UTC.
export function periodOf({ since, until }, now = Date.now()) {
  const at = (text) => Date.parse(/^\d{4}-\d\d-\d\d$/.test(text) ? `${text}T00:00` : text)
  const to = until === undefined ? now : at(until)
  const from = since === undefined ? to - 3 * DAY : at(since)
  return Number.isNaN(from) || Number.isNaN(to) || from >= to ? null : { from, to }
}

// ---------- the command ----------

async function main() {
  let period = null
  try {
    period = periodOf(parseArgs({ options: { since: { type: 'string' }, until: { type: 'string' } } }).values)
  } catch {
    // said below, without the arguments
  }
  if (period === null) {
    console.error('Usage: node scripts/flow-measure.mjs [--since {YYYY-MM-DD}] [--until {YYYY-MM-DD}]')
    return 2
  }
  const claude = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
  const base = (process.env.SELO_OPS_URL || 'http://127.0.0.1:3900').replace(/\/+$/, '')
  const get = async (path) => {
    try {
      const answer = await fetch(base + path, { signal: AbortSignal.timeout(30_000) })
      return answer.ok ? await answer.json() : null
    } catch {
      return null
    }
  }
  console.log(render(rowsOf(await measure({ ops: process.env.SELO_OPS_DIR || join(claude, 'selo'), get, period }))))
  return 0
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = await main()
  } catch (error) {
    // Its message may hold a path or a text read: its kind alone.
    console.error(`flow-measure: failed (${error instanceof Error ? error.constructor.name : 'unknown'})`)
    process.exitCode = 1
  }
}

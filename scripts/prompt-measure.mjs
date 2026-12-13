// Measures the project's prompts before and after the prompt audit (.planning/blueprints/2026-12-12-prompt-audit.md):
// the size of the instructions, the first prompts and the tools, the stale references, then real runs on invented notes.
// Run from api/ (tsx reads the API's TypeScript as it is):
//   npx tsx ../scripts/prompt-measure.mjs before|after    measures (real model runs), then writes prompt-audit-{phase}.json
//   npx tsx ../scripts/prompt-measure.mjs static          prints the part with no model run, writes nothing
//   npx tsx ../scripts/prompt-measure.mjs html            renders prompt-audit.html from the JSON files present
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, posix, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(fileURLToPath(import.meta.url), '../..')
const ASSETS = join(ROOT, '.planning/blueprints/assets')
const ROUNDS = 3
// An example place: the builders' output alone, never this machine's paths.
const PLACE = { projectId: 'projet-exemple', folder: 'C:/projets/exemple', baseBranch: 'main' }

// ---------- pure functions ----------

export function textSizeOf(text) {
  const characters = text.replace(/\r\n/g, '\n').length
  return { characters, tokens: Math.ceil(characters / 4) }
}

const sumOf = (sizes) => ({ characters: sizes.reduce((n, s) => n + s.characters, 0), tokens: sizes.reduce((n, s) => n + s.tokens, 0) })

// The globs of a rule's front matter, null when it has none: the rule is then always loaded.
export function rulePathsOf(text) {
  const front = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, '\n'))?.[1]
  if (front === undefined || !/^paths:/m.test(front)) return null
  const list = /^paths:[ ]*\n((?:[ ]+- .*(?:\n|$))+)/m.exec(front)?.[1]
  if (list === undefined) throw new Error('paths: of a rule is not a list, one glob per line')
  return list.trimEnd().split('\n').map((l) => l.replace(/^ +- /, '').replace(/^"(.*)"$/, '$1'))
}

// What a session on a component loads of the project's instructions: always, and with the files it touches.
export function contextOf(files, component, tracked) {
  const own = tracked.filter((f) => f.startsWith(`${component}/`))
  const rules = files.filter((f) => f.path.startsWith('.claude/rules/')).map((f) => ({ ...f, globs: rulePathsOf(f.text) }))
  const loaded = [...files.filter((f) => f.path === 'CLAUDE.md' || f.path === `${component}/CLAUDE.md`), ...rules.filter((r) => r.globs === null)]
  const conditional = rules.filter((r) => r.globs?.some((g) => own.some((f) => posix.matchesGlob(f, g))))
  const part = (list) => ({ files: list.map((f) => f.path), ...sumOf(list) })
  return { loaded: part(loaded), conditional: part(conditional) }
}

// The code spans of a Markdown text, outside its fenced blocks.
export function spansOf(text) {
  let isFenced = false
  return text.split(/\r?\n/).flatMap((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) {
      isFenced = !isFenced
      return []
    }
    return isFenced ? [] : [...line.matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)].map((m) => ({ ref: m[2], line: i + 1 }))
  })
}

// A mechanical rule, not a reading: its false hits are named one by one in the fixtures' `ignored`.
export function staleOf(text, { files, isGitIgnored, skills, components, npmScripts, ignored }) {
  const folders = new Set(files.flatMap((f) => f.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))))
  const entries = [...files, ...folders]
  const extensions = new Set(files.map((f) => posix.extname(f)).filter((e) => e !== ''))
  const isIgnored = (ref) => ignored.some((i) => i.ref === ref)
  const found = []
  const add = (line, ref, reason) => {
    if (!isIgnored(ref) && !found.some((f) => f.line === line && f.ref === ref)) found.push({ line, ref, reason })
  }
  for (const { ref, line } of spansOf(text)) {
    // A span that starts with « / » is a route or a slash command.
    if (/^[\w.@-][\w.@/-]*$/.test(ref) && (ref.includes('/') || extensions.has(posix.extname(ref)))) {
      const path = ref.replace(/^\.\//, '').replace(/\/$/, '')
      if (!entries.some((e) => e === path || e.endsWith(`/${path}`)) && !isGitIgnored(path)) add(line, ref, 'aucun fichier ni dossier de ce nom')
    }
    const words = /^\/selo-flow:run\s+(.+)$/.exec(ref)?.[1].split(/\s+/) ?? []
    if (words.some((w) => ![...components, 'all', 'demo', 'stop'].includes(w) && !/^(--\w|\{|\[|…)/.test(w))) add(line, ref, 'mot que la commande run ne connaît pas')
  }
  text.split(/\r?\n/).forEach((content, i) => {
    for (const [ref, name] of content.matchAll(/\/selo-flow:([a-z][\w-]*)/g)) if (!skills.includes(name)) add(i + 1, ref, 'aucune skill de ce nom')
    for (const [, name] of content.matchAll(/the `([\w:-]+)` skill/g)) if (!skills.includes(name.replace(/^selo-flow:/, ''))) add(i + 1, name, 'aucune skill de ce nom')
    for (const [ref, name] of content.matchAll(/npm run ([a-z][\w:-]*)/g)) if (!npmScripts.includes(name)) add(i + 1, ref, 'aucun script npm de ce nom')
  })
  return found.sort((a, b) => a.line - b.line)
}

export function medianOf(values) {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
}

// The middle half of the values, from the first to the third quartile.
export function middleHalfOf(values) {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const at = (share) => {
    const i = (sorted.length - 1) * share
    return sorted[Math.floor(i)] + (sorted[Math.ceil(i)] - sorted[Math.floor(i)]) * (i % 1)
  }
  return [at(0.25), at(0.75)]
}

export function rateOf(runs) {
  const count = (outcome) => runs.filter((r) => r.outcome === outcome).length
  return { total: runs.length, ok: count('ok'), unreadable: count('unreadable'), failed: count('failed') }
}

// The highest rate 0 out of n leaves possible, at 95 %.
export const upperBoundOf = (n) => 1 - 0.05 ** (1 / n)

// One run, read from the CLI's own output: failed when the CLI failed or was stopped, unreadable when it answered and the
// service made nothing of it (`result` null). A figure the CLI does not give stays null.
export function outcomeOf({ exitCode, stdout, stderr = '', error = null }, result) {
  let cli = null
  try {
    cli = JSON.parse(stdout)
  } catch {
    // no JSON: the run failed or was stopped
  }
  const usage = Object.values(cli?.modelUsage ?? {})
  const sum = (...keys) => usage.reduce((n, u) => n + keys.reduce((m, k) => m + (u[k] ?? 0), 0), 0)
  const isAnswered = exitCode === 0 && cli !== null && cli.is_error !== true
  const outcome = result !== null ? 'ok' : isAnswered ? 'unreadable' : 'failed'
  return {
    outcome,
    result,
    detail: outcome === 'ok' ? null : String(cli?.result ?? error ?? (stderr.trim() || `exit code ${String(exitCode)}`)).slice(0, 400),
    durationMs: cli?.duration_ms ?? null,
    tokens: usage.length === 0 ? null : { input: sum('inputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens'), output: sum('outputTokens') },
    models: Object.keys(cli?.modelUsage ?? {}),
  }
}

export function summaryOf(runs) {
  const durations = runs.map((r) => r.durationMs).filter((d) => d !== null)
  return {
    ...rateOf(runs),
    durationMs: { median: medianOf(durations), min: durations.length ? Math.min(...durations) : null, max: durations.length ? Math.max(...durations) : null },
    inputTokens: medianOf(runs.map((r) => r.tokens?.input ?? null)),
    outputTokens: medianOf(runs.map((r) => r.tokens?.output ?? null)),
  }
}

// ---------- the static part ----------

const git = (args, cwd = ROOT) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const linesOf = (text) => text.split('\n').filter((l) => l !== '')
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const api = (path) => import(pathToFileURL(join(ROOT, 'api/src', path)).href)
const fixtures = () => readJson(join(ROOT, 'scripts/prompt-measure.fixtures.json'))

// The plugin's own checkout, which its marketplace is read from: its tracked files are needed, not an installed copy.
const pluginRoot = () => process.env.SELO_PLUGIN_ROOT ?? join(readJson(join(ROOT, '.claude/settings.json')).extraKnownMarketplaces.selo.source.path, 'plugins/selo-flow')

async function measureStatic(phase) {
  const tracked = linesOf(git(['ls-files']))
  const plugin = pluginRoot()
  const pluginFiles = linesOf(git(['ls-files'], plugin))
  const files = tracked
    .filter((f) => posix.basename(f) === 'CLAUDE.md' || (f.startsWith('.claude/rules/') && f.endsWith('.md')))
    .map((path) => {
      const text = readFileSync(join(ROOT, path), 'utf8')
      return { path, text, ...textSizeOf(text) }
    })

  const { orchestratorInstructionsOf, devAgentInstructionsOf } = await api('features/launches/launches.prompt.ts')
  const { AGENT_TOOLS, DEV_AGENT_TOOLS } = await api('features/agent-tools/agent-tools.schema.ts')
  const { z } = createRequire(join(ROOT, 'api/package.json'))('zod')
  const orchestrator = orchestratorInstructionsOf(PLACE)
  const devAgent = devAgentInstructionsOf(PLACE)
  const tools = AGENT_TOOLS.map(({ name, description, input }) => {
    // As the API's catalogue serves it (agent-tools.service.ts).
    const schema = JSON.stringify(z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }))
    return { name, isDevAgentOnly: DEV_AGENT_TOOLS.includes(name), description: description.length, inputSchema: schema.length, ...textSizeOf(description + schema) }
  })

  const packages = tracked.filter((f) => posix.basename(f) === 'package.json')
  const components = [...readFileSync(join(ROOT, 'selo.yaml'), 'utf8').matchAll(/^\s+- name: (\S+)/gm)].map((m) => m[1])
  const { ignored } = fixtures()
  const known = {
    files: [...tracked, ...pluginFiles],
    isGitIgnored: (path) => ['', ...components.map((c) => `${c}/`)].some((base) => [path, `${path}/`].some((p) => spawnSync('git', ['check-ignore', '-q', base + p], { cwd: ROOT }).status === 0)),
    skills: pluginFiles.flatMap((f) => /^(?:skills|stacks\/[^/]+\/skills)\/([^/]+)\//.exec(f)?.[1] ?? []),
    components,
    npmScripts: packages.flatMap((f) => Object.keys(readJson(join(ROOT, f)).scripts ?? {})),
    ignored,
  }
  const sources = [
    ...files.map((f) => ({ source: f.path, text: f.text })),
    { source: "premier prompt de l'orchestrateur", text: orchestrator },
    // The dev agent's prompt opens with the orchestrator's: its own part alone, so that nothing counts twice.
    { source: "premier prompt de l'agent dev", text: devAgent.replace(orchestrator, '') },
    ...AGENT_TOOLS.map((t) => ({ source: `outil ${t.name}`, text: t.description })),
  ]

  return {
    phase,
    date: new Date().toISOString().slice(0, 10),
    commit: git(['rev-parse', '--short=8', 'HEAD']).trim(),
    // What was measured and is not in that commit: empty for « before ».
    modified: linesOf(git(['status', '--porcelain', '--', 'api/src', '.claude/rules', ...files.map((f) => f.path)])).map((l) => l.slice(3)),
    versions: {
      cli: execFileSync(process.env.CLAUDE_BIN ?? 'claude', ['--version'], { encoding: 'utf8' }).trim(),
      plugin: readJson(join(plugin, '.claude-plugin/plugin.json')).version,
      node: process.version,
    },
    files: files.map(({ text: _, ...f }) => f),
    context: Object.fromEntries(['api', 'web'].map((c) => [c, contextOf(files, c, tracked)])),
    prompts: { orchestrator: textSizeOf(orchestrator), devAgent: textSizeOf(devAgent) },
    tools: { list: tools, orchestrator: sumOf(tools.filter((t) => !t.isDevAgentOnly)), devAgent: sumOf(tools) },
    stale: sources.flatMap(({ source, text }) => staleOf(text, known).map((s) => ({ source, ...s }))),
    ignored,
  }
}

// ---------- the real runs ----------

// What the runs depend on and no commit names yet: the uncommitted changes, with the new files of the API and the fixtures.
function uncommittedHash() {
  const hash = createHash('sha256').update(git(['diff', 'HEAD']))
  for (const file of linesOf(git(['ls-files', '--others', '--exclude-standard', '--', 'api/src', 'scripts/prompt-measure.fixtures.json']))) hash.update(file).update(readFileSync(join(ROOT, file)))
  return hash.digest('hex').slice(0, 12)
}

async function measureRuns(commit, phase) {
  const { createClaudeRunner } = await api('features/questions/questions.runner.ts')
  const { createTicketService } = await api('features/tickets/tickets.service.ts')
  const { createTodoService } = await api('features/todos/todos.service.ts')
  const { ESTIMATE_MODEL, ESTIMATE_TIMEOUT_MS } = await api('features/todos/todos.estimate.ts')
  const { INTAKE_TIMEOUT_MS } = await api('features/tickets/tickets.intake.ts')
  const { systemClock } = await api('shared/clock.ts')
  const { notes, todos } = fixtures()

  // Node's spawn, with a copy of what the CLI wrote: its own duration and tokens, as the services do not give them.
  let raw
  const spy = (bin, args, options) => {
    const child = spawn(bin, args, options)
    const own = (raw = { exitCode: null, stdout: '', stderr: '', error: null })
    child.stdout?.on('data', (chunk) => (own.stdout += chunk))
    child.stderr?.on('data', (chunk) => (own.stderr += chunk))
    child.on('close', (code) => (own.exitCode = code))
    child.on('error', (error) => (own.spawnError = error.message))
    return child
  }
  // As server.ts builds it.
  const runner = createClaudeRunner({ bin: process.env.CLAUDE_BIN ?? 'claude', spawn: spy, options: { model: ESTIMATE_MODEL, tools: '' } })
  const unused = new Proxy({}, { get: (_, key) => () => { throw new Error(`stub: ${String(key)} is not part of the measure`) } })
  const root = mkdtempSync(join(tmpdir(), 'selo-measure-'))
  mkdirSync(join(root, '.planning'))
  const projects = { rootOf: () => root }
  const ticketService = createTicketService({
    projects, bugs: unused, links: unused.links, sessionsById: unused.sessionsById, devAgents: unused, research: unused.research, deepen: unused.deepen, runner,
    appSettings: { read: async () => undefined }, attachments: { describe: () => [] }, orchestrators: unused, projectIds: unused.projectIds, clock: systemClock, estimateRuns: new Set(),
  })
  const todoService = createTodoService({ projects, runner, devAgents: unused, clock: systemClock, estimateRuns: new Set() })

  const intake = async (note) => {
    try {
      return (await ticketService.suggest('p', note.text)).type
    } catch (error) {
      raw.error = error.message
      return null
    }
  }
  const estimate = async (todo) => {
    const { id } = todoService.add('p', { title: todo.title, description: todo.description ?? '' })
    for (;;) {
      const item = todoService.list('p').items.find((i) => i.id === id)
      if (!item.isEstimating) return item.size
      await sleep(100)
    }
  }

  // Each run saved as it ends, in the temp folder: a cut measure goes on where it stopped, on the same code alone.
  const saved = join(tmpdir(), `selo-prompt-measure-${phase}-${commit}-${uncommittedHash()}.json`)
  const runs = existsSync(saved) ? readJson(saved) : { intake: [], estimate: [] }
  try {
    for (const [name, items, measure] of [['intake', notes, intake], ['estimate', todos, estimate]]) {
      for (let round = 1; round <= ROUNDS; round++) {
        for (const item of items) {
          if (runs[name].some((r) => r.itemId === item.id && r.round === round)) continue
          const result = await measure(item)
          if (raw.spawnError !== undefined) throw new Error(`Claude Code did not start: ${raw.spawnError}`)
          const run = { itemId: item.id, round, ...outcomeOf(raw, result) }
          runs[name].push(run)
          writeFileSync(saved, JSON.stringify(runs))
          console.log(`${name} ${String(runs[name].length)}/${String(items.length * ROUNDS)} ${item.id} ${run.outcome} ${String(run.result)} ${String(run.durationMs)} ms`)
        }
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 })
  }
  return { timeouts: { intake: INTAKE_TIMEOUT_MS, estimate: ESTIMATE_TIMEOUT_MS }, runs, summary: { intake: summaryOf(runs.intake), estimate: summaryOf(runs.estimate) }, saved }
}

async function measure(phase) {
  const file = join(ASSETS, `prompt-audit-${phase}.json`)
  if (existsSync(file)) throw new Error(`${file} exists: its runs are never replayed; delete it by hand to measure again`)
  const fixed = await measureStatic(phase)
  if (phase === 'before' && fixed.modified.length > 0) throw new Error(`before measures the committed files, these are modified: ${fixed.modified.join(', ')}`)
  const { saved, ...real } = await measureRuns(fixed.commit, phase)
  writeFileSync(file, `${JSON.stringify({ ...fixed, ...real }, null, 2)}\n`)
  rmSync(saved)
  console.log(`written ${file}`)
}

// ---------- the page ----------

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const NONE = 'non mesuré'
const number = (n, digits = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: digits })
const signed = (n, text) => (n === 0 ? '0' : `${n > 0 ? '+' : '−'}${text(Math.abs(n))}`)
const count = (n) => (n === null ? NONE : number(n))
const seconds = (ms) => (ms === null ? NONE : `${number(ms / 1000, 1)}\u00a0s`)
const gapOf = (before, after, show = number) => {
  if (before == null || after == null) return '–'
  const percent = before === 0 ? '' : ` (${signed(Math.round(((after - before) / before) * 100), number)}\u00a0%)`
  return signed(after - before, show) + (after === before ? '' : percent)
}

// heads and cells are plain text, escaped here; the first cell of a row names it.
const table = (caption, heads, rows) => `<div class="scroll" role="region" aria-label="${esc(caption)}" tabindex="0"><table>
<caption>${esc(caption)}</caption>
<thead><tr>${heads.map((h) => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead>
<tbody>${rows.map(([name, ...cells]) => `<tr><th scope="row">${esc(name)}</th>${cells.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('\n')}</tbody>
</table></div>`

// Sizes by name: both measures of « avant » alone, then the tokens of the two and their gap; a name may be in one only.
function sizeTable(caption, head, before, after) {
  if (after === null) return table(caption, [head, 'Avant, caractères', 'Avant, tokens estimés'], before.map(([name, s]) => [name, number(s.characters), number(s.tokens)]))
  const names = [...new Set([...before, ...after].map(([name]) => name))]
  const tokens = (list, name) => list.find(([n]) => n === name)?.[1].tokens
  return table(caption, [head, 'Avant, tokens estimés', 'Après, tokens estimés', 'Écart'], names.map((name) => {
    const [b, a] = [tokens(before, name), tokens(after, name)]
    return [name, b === undefined ? 'absent' : number(b), a === undefined ? 'absent' : number(a), gapOf(b, a)]
  }))
}

function runTable(caption, before, after) {
  const lines = [
    ['Runs', (s) => s.total, count],
    ['Réponses lues', (s) => s.ok, count],
    ['Réponses illisibles', (s) => s.unreadable, count],
    ['Runs en échec', (s) => s.failed, count],
    ['Durée médiane', (s) => s.durationMs.median, seconds],
    ['Durée la plus courte', (s) => s.durationMs.min, seconds],
    ['Durée la plus longue', (s) => s.durationMs.max, seconds],
    ['Tokens en entrée, médiane', (s) => s.inputTokens, count],
    ['Tokens en sortie, médiane', (s) => s.outputTokens, count],
  ]
  return table(caption, ['Mesure', 'Avant', ...(after === null ? [] : ['Après', 'Écart'])], lines.map(([name, pick, show]) => [name, show(pick(before)), ...(after === null ? [] : [show(pick(after)), gapOf(pick(before), pick(after), show)])]))
}

const place = (component) => (component === 'web' ? 'le web' : `l'${component}`)

// The after median against the middle half of the before runs, then text by text: the texts differ more from one another
// than the two versions do, so a rise on every text counts even inside that spread.
function spreadList(before, after) {
  const measures = [['durée', (r) => r.durationMs, seconds], ['tokens en entrée', (r) => r.tokens?.input ?? null, count], ['tokens en sortie', (r) => r.tokens?.output ?? null, count]]
  return [['intake', 'Tickets'], ['estimate', 'Estimations']].flatMap(([key, what]) => measures.map(([name, pick, show]) => {
    const half = middleHalfOf(before.runs[key].map(pick))
    const [b, a] = [medianOf(before.runs[key].map(pick)), medianOf(after.runs[key].map(pick))]
    if (half === null || a === null) return `<li>${esc(`${what}, ${name} : ${NONE}.`)}</li>`
    const verdict = a >= half[0] && a <= half[1] ? "dans la dispersion des runs d'avant" : "hors de la dispersion des runs d'avant"
    const items = [...new Set(before.runs[key].map((r) => r.itemId))]
    const own = (r, id) => medianOf(r.runs[key].filter((run) => run.itemId === id).map(pick))
    const up = items.filter((id) => own(before, id) !== null && own(after, id) > own(before, id)).length
    return `<li>${esc(`${what}, ${name} : médiane ${show(b)} avant, ${show(a)} après ; ${verdict} (moitié centrale : ${show(half[0])} à ${show(half[1])}) ; en hausse sur ${number(up)} texte${up > 1 ? 's' : ''} sur ${number(items.length)}.`)}</li>`
  })).join('\n')
}

const barsOf = (r) => [
  ["Travail sur l'api, racine et composant", r.context.api.loaded.tokens],
  ['Travail sur le web, racine et composant', r.context.web.loaded.tokens],
  ["Premier prompt de l'orchestrateur", r.prompts.orchestrator.tokens],
  ["Premier prompt de l'agent dev", r.prompts.devAgent.tokens],
  ["Outils de l'orchestrateur", r.tools.orchestrator.tokens],
  ["Outils de l'agent dev", r.tools.devAgent.tokens],
]

function bars(before, after) {
  const rows = barsOf(before).map(([name, b], i) => [name, after === null ? [['now', '', b]] : [['was', 'Avant ', b], ['now', 'Après ', barsOf(after)[i][1]]]])
  const max = Math.max(...rows.flatMap(([, marks]) => marks.map(([, , v]) => v)))
  const legend = after === null ? '' : '<p class="legend"><span><i class="was"></i>Avant</span><span><i class="now"></i>Après</span></p>'
  return `${legend}<ul class="bars">${rows.map(([name, marks]) => `<li><span class="name">${esc(name)}</span><span class="marks">${marks.map(([kind, label, v]) => `<span class="mark"><i class="${kind}" style="width:${((v / max) * 100).toFixed(1)}%"></i><b><span class="sr">${label}</span>${esc(number(v))}</b></span>`).join('')}</span></li>`).join('\n')}</ul>`
}

// Written for this one pair of measures: only its figures are computed.
function whyOf(before, after) {
  const gap = (pick) => signed(pick(after) - pick(before), number)
  const root = (r) => r.files.find((f) => f.path === 'CLAUDE.md')?.tokens ?? 0
  const load = (c) => `${number(after.context[c].loaded.tokens)} tokens contre ${number(before.context[c].loaded.tokens)}`
  const time = (key) => `${seconds(before.summary[key].durationMs.median)} à ${seconds(after.summary[key].durationMs.median)}`
  return [`Consignes à charger : ${load('api')} pour travailler sur l'api, ${load('web')} pour le web. Le CLAUDE.md de la racine prend ${gap(root)} tokens, pour la section « Landing » ajoutée.`,
    `Premier prompt et outils ensemble, l'agent dev reçoit ${gap((r) => r.prompts.devAgent.tokens + r.tools.devAgent.tokens)} tokens et l'orchestrateur ${gap((r) => r.prompts.orchestrator.tokens + r.tools.orchestrator.tokens)} : leurs prompts ont maigri (${gap((r) => r.prompts.devAgent.tokens)} et ${gap((r) => r.prompts.orchestrator.tokens)}), mais des descriptions d'outils plus complètes, surtout celle de hand_off, pèsent davantage (${gap((r) => r.tools.devAgent.tokens)} et ${gap((r) => r.tools.orchestrator.tokens)}).`,
    `Tri et estimation : ${number(before.summary.intake.unreadable + before.summary.estimate.unreadable)} réponse illisible avant, ${number(after.summary.intake.unreadable + after.summary.estimate.unreadable)} après. La sortie structurée ne montre donc aucun gain sur cet échantillon, et elle coûte : ${gap((r) => r.summary.intake.inputTokens)} et ${gap((r) => r.summary.estimate.inputTokens)} tokens en entrée par run, une durée médiane passée de ${time('intake')} pour un ticket et de ${time('estimate')} pour une estimation.`]
}

const OUTCOMES = { ok: 'lue', unreadable: 'illisible', failed: 'échec' }
const runList = (title, runs) => `<details><summary>${esc(title)}</summary>
${table(title, ['Texte', 'Passage', 'Réponse', 'Résultat', 'Durée', 'Tokens en entrée', 'Tokens en sortie'], runs.map((r) => [r.itemId, r.round, OUTCOMES[r.outcome], r.result ?? r.detail, seconds(r.durationMs), count(r.tokens?.input ?? null), count(r.tokens?.output ?? null)]))}
</details>`

const sampleNote = (s) => {
  const base = `${number(s.unreadable)} réponse${s.unreadable > 1 ? 's' : ''} illisible${s.unreadable > 1 ? 's' : ''} sur ${number(s.total)} runs`
  return s.unreadable === 0 ? `${base} : cela écarte seulement, à 95\u00a0%, un taux réel supérieur à environ ${number(upperBoundOf(s.total) * 100)}\u00a0%, pas les petits taux.` : `${base} : sur un si petit échantillon, le taux réel peut s'en éloigner beaucoup.`
}

const CSS = `
:root{color-scheme:light dark;--ground:light-dark(#e7e4df,#171513);--panel:light-dark(#fff,#221f1c);--ink:light-dark(#171513,#f0ece6);--soft:light-dark(#59534c,#b5ada3);--line:light-dark(#d3cec6,#3b3631);--now:light-dark(#c8371e,#e2593f);--was:light-dark(#8b8379,#8f877d)}
:root[data-theme=light]{color-scheme:light}
:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;background:var(--ground);color:var(--ink);font:400 16px/1.55 system-ui,"Segoe UI",sans-serif}
main{max-width:1080px;margin:0 auto;padding:40px 16px 64px}
h1,h2,h3{font-weight:700;line-height:1.12;letter-spacing:-.015em;text-wrap:balance;margin:0}
h1{font-size:clamp(32px,5.2vw,52px);max-width:26ch}
h2{font-size:32px;margin:56px 0 12px}
h3{font-size:20px;margin:28px 0 12px}
p,ul{margin:0 0 16px;max-width:70ch}
code{font-family:ui-monospace,Consolas,monospace;font-size:.92em;overflow-wrap:anywhere}
.lead{margin-top:16px;font-size:18px}
.phase{margin:0 0 12px;color:var(--soft)}
.top{display:grid;gap:16px;margin-top:28px}
.panel{background:var(--panel);border-radius:6px;padding:20px}
.figures{display:grid;gap:28px;align-content:start;margin:0}
.figures dt{color:var(--soft);font-size:15px}
.figures dd{margin:0;font-weight:700;font-size:32px;line-height:1.2}
.figures dd small{display:block;font-weight:400;font-size:14px;line-height:1.45;color:var(--soft)}
.panel p{font-size:14px;color:var(--soft);margin:16px 0 0}
.panel .label{font-size:18px;line-height:1.25;font-weight:700;color:var(--ink);margin:0 0 16px}
.bars{list-style:none;padding:0;margin:0;display:grid;gap:12px;max-width:none}
.name{display:block;font-size:15px}
.marks{display:grid;gap:2px}
.mark{display:flex;align-items:center;gap:8px;padding-right:64px}
.mark i{height:14px;border-radius:0 4px 4px 0;flex:none;min-width:2px}
.mark b{font-size:15px;margin-right:-64px;white-space:nowrap}
i.now{background:var(--now)}i.was{background:var(--was)}
.panel .legend{display:flex;gap:20px;margin:0 0 12px}
.legend i{display:inline-block;width:12px;height:12px;border-radius:2px;margin-right:6px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.scroll{overflow-x:auto;background:var(--panel);border-radius:6px;margin:0 0 20px}
.scroll:focus-visible,summary:focus-visible{outline:2px solid var(--now);outline-offset:2px}
table{border-collapse:collapse;width:100%;font-size:15px}
caption{text-align:left;font-weight:700;padding:16px 16px 8px}
th,td{padding:8px 16px;text-align:left;vertical-align:top;border-top:1px solid var(--line)}
thead th{border-top:0;color:var(--soft);font-weight:400;font-size:14px}
tbody th{font-weight:400;overflow-wrap:anywhere;min-width:150px}
details{margin:0 0 20px}
summary{cursor:pointer;padding:8px 0;text-decoration:underline;text-underline-offset:3px}
@media (max-width:500px){th,td{padding:8px}caption{padding:16px 8px 8px}tbody th{min-width:100px}}
@media (min-width:800px){.top{grid-template-columns:minmax(0,1fr) minmax(0,2fr)}.panel{padding:24px}}
`

export function renderHtml(before, after) {
  const now = after ?? before
  const both = (pick) => [pick(before), after === null ? null : pick(after)]
  const sizes = (pick) => both((r) => pick(r).map(({ path, name, ...s }) => [path ?? name, s]))
  const contexts = (r) => ['api', 'web'].flatMap((c) => [
    [`Travail sur ${place(c)}, racine et composant`, r.context[c].loaded],
    [`Travail sur ${place(c)}, règles selon les fichiers touchés`, r.context[c].conditional],
  ]).concat([
    ["Premier prompt de l'orchestrateur", r.prompts.orchestrator],
    ["Premier prompt de l'agent dev", r.prompts.devAgent],
    [`Outils de l'orchestrateur (${number(r.tools.list.filter((t) => !t.isDevAgentOnly).length)})`, r.tools.orchestrator],
    [`Outils de l'agent dev (${number(r.tools.list.length)})`, r.tools.devAgent],
  ])
  const title = after === null
    ? `Travailler sur l'api charge environ ${number(before.context.api.loaded.tokens)} tokens de consignes du projet`
    : 'Des textes corrigés mais un peu plus longs, des réponses un peu plus lentes, aucun gain de fiabilité visible'
  const was = (text) => (after === null ? '' : `, avant ${text}`)
  const figure = (label, value, note) => `<div><dt>${esc(label)}</dt><dd>${esc(value)}<small>${esc(note)}</small></dd></div>`
  const runFigure = (label, key) => {
    const s = now.summary[key]
    const b = before.summary[key]
    return figure(label, `${number(s.unreadable)} sur ${number(s.total)}`, `${number(s.failed)} run${s.failed > 1 ? 's' : ''} en échec${was(`${number(b.unreadable)} illisibles et ${number(b.failed)} en échec`)}`)
  }
  const unread = (r) => [...r.runs.intake, ...r.runs.estimate].filter((run) => run.durationMs === null || run.tokens === null).length
  const loadedNames = before.context.api.loaded.files.filter((f) => f.startsWith('.claude/')).join(', ') || 'aucune'
  const rowsOfStale = (r) => r.stale.map((s) => [s.ref, s.source, s.line, s.reason])
  const states = [['Avant', before], ...(after === null ? [] : [['Après', after]])]

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Audit des prompts</title>
<meta name="claude:search" content="${esc(`Mesures des consignes, des premiers prompts et des outils donnés aux agents de Selo Ops${after === null ? ", avant toute correction" : ', avant et après les corrections : textes corrigés mais un peu plus longs, réponses un peu plus lentes, aucun gain de fiabilité visible'}. Taille en tokens estimés, références périmées, réponses illisibles sur de vrais runs de tri de tickets et d'estimation. Méthode, échantillons et ce qui n'est pas mesuré.`)}">
<style>${CSS}</style>
</head>
<body>
<main>
<p class="phase">${after === null ? "État « avant » seulement : aucune correction n'est encore faite, rien n'est comparé ici." : 'État avant et après les corrections.'}</p>
<h1>${esc(title)}</h1>
<p class="lead">Cette page mesure les consignes écrites par le projet, sans celles que Claude Code ajoute lui-même.</p>
${after === null ? '' : whyOf(before, after).map((text) => `<p class="lead">${esc(text)}</p>`).join('\n')}
<div class="top">
<dl class="panel figures">
${runFigure('Tri des tickets, réponses illisibles', 'intake')}
${runFigure('Estimation des tâches, réponses illisibles', 'estimate')}
${figure('Références périmées', number(now.stale.length), `dans les consignes, les prompts et les outils${was(number(before.stale.length))}`)}
</dl>
<section class="panel" aria-labelledby="sizes">
<p class="label" id="sizes">Ce que chaque agent reçoit, en tokens estimés</p>
${bars(before, after)}
<p>Un token estimé vaut quatre caractères : bon pour comparer deux versions, pas pour prévoir un coût.</p>
</section>
</div>

<h2>Vrais runs</h2>
<p>${esc(`${number(new Set(before.runs.intake.map((r) => r.itemId)).size)} notes et ${number(new Set(before.runs.estimate.map((r) => r.itemId)).size)} tâches inventées, ${number(Math.max(...before.runs.intake.map((r) => r.round)))} passages chacune, un run à la fois. « Illisible » : le modèle a répondu, mais le service n'a rien pu en tirer. « Échec » : erreur de Claude Code ou délai dépassé (${seconds(before.timeouts.intake)} pour un ticket, ${seconds(before.timeouts.estimate)} pour une estimation).`)}</p>
<ul>${states.flatMap(([name, r]) => [['tickets', r.summary.intake], ['estimations', r.summary.estimate]].map(([what, s]) => `<li>${esc(`${name}, ${what} : ${sampleNote(s)}`)}</li>`)).join('')}</ul>
${runTable('Tri des tickets', before.summary.intake, after?.summary.intake ?? null)}
${runTable('Estimation des tâches', before.summary.estimate, after?.summary.estimate ?? null)}
${after === null ? '' : `<h3>Durée et tokens : l'écart dépasse-t-il le hasard ?</h3>
<ul>${spreadList(before, after)}</ul>`}
${states.flatMap(([name, r]) => [runList(`${name}, chaque run du tri des tickets`, r.runs.intake), runList(`${name}, chaque run de l'estimation`, r.runs.estimate)]).join('\n')}

<h2>Références périmées</h2>
<p>Un chemin, une skill, une commande ou un script cité qui n'existe ni dans ce dépôt ni dans le plugin selo. La règle est mécanique ; ses fausses alertes sont écartées une par une, avec leur raison.</p>
${states.map(([name, r]) => (r.stale.length === 0 ? `<p>${name} : aucune.</p>` : table(`${name} : ${number(r.stale.length)}`, ['Référence', 'Où', 'Ligne', 'Pourquoi'], rowsOfStale(r)))).join('\n')}
${now.ignored.length === 0 ? '' : `<details><summary>${esc(`Les ${number(now.ignored.length)} fausses alertes écartées`)}</summary>
${table('Fausses alertes écartées', ['Citation', 'Raison'], now.ignored.map((i) => [i.ref, i.reason]))}
</details>`}

${after === null ? '' : `<h2>Corrigé à la lecture</h2>
<p>Compté à la main pendant la relecture, pas par le script.</p>
<ul>
<li>26 faits faux ou incomplets corrigés dans les notes et les prompts : 11 en relisant les prompts de session et les notes sur les agents, les outils et Claude Code, 15 dans les autres notes.</li>
<li>9 imports manquants ajoutés à la liste des imports entre features.</li>
</ul>
`}
<h2>Tailles en détail</h2>
${sizeTable('Ce que chaque agent reçoit', 'Texte', ...both(contexts))}
${sizeTable('Fichiers de consignes', 'Fichier', ...sizes((r) => [...r.files].sort((a, b) => b.tokens - a.tokens)))}
${sizeTable('Outils : description et schéma', 'Outil', ...sizes((r) => [...r.tools.list].sort((a, b) => b.tokens - a.tokens).map((t) => ({ ...t, name: `${t.name}${t.isDevAgentOnly ? ' (agent dev seul)' : ''}` }))))}

<h2>Méthode</h2>
<ul>
<li>Racine et composant : au démarrage, une session charge le <code>CLAUDE.md</code> de la racine et les règles sans <code>paths:</code> (${esc(loadedNames)}) ; celui du composant s'ajoute quand elle ouvre un fichier de son dossier. Selon les fichiers touchés : les règles dont un motif couvre au moins un fichier du composant ; la somme est donc un maximum.</li>
<li>Caractères comptés sur le fichier entier, en-tête compris, une fin de ligne comptant pour un.</li>
<li>Les premiers prompts sont construits par le code de l'application pour un projet d'exemple, sans la demande de la personne. Les outils de l'agent dev comprennent ceux de l'orchestrateur.</li>
<li>Les runs passent par le code des services, hors de l'application. Durée et tokens sont ceux que Claude Code donne lui-même ; les tokens en entrée comprennent le cache.</li>
${states.map(([name, r]) => `<li>${esc(`${name} : mesuré le ${r.date} sur le commit ${r.commit}${r.modified.length === 0 ? '' : ` plus ${number(r.modified.length)} fichiers modifiés`}, Claude Code ${r.versions.cli}, plugin selo ${r.versions.plugin}, modèle ${[...new Set([...r.runs.intake, ...r.runs.estimate].flatMap((run) => run.models))].join(', ') || NONE}.`)}</li>`).join('\n')}
</ul>

<h2>Non mesuré</h2>
<ul>
<li>Une référence qui existe mais dit quelque chose de faux, une référence placée dans un bloc de code, ou une qui commence par « / » (hors skills et commandes selo) : la règle ne les voit pas.</li>
<li>Le prompt propre de Claude Code, les fichiers personnels et les plugins, que chaque session charge aussi.</li>
<li>Le nombre exact de tokens des textes : seulement l'estimation.</li>
<li>La justesse des réponses : un type ou une taille lisible peut être un mauvais choix.</li>
<li>Le tri d'un ticket avec images, et les autres prompts de l'application.</li>
<li>L'effet des consignes sur le travail des agents.</li>
${after === null ? '' : "<li>La part de la charge de Claude dans les durées : avant et après ont tourné à des moments différents.</li>"}
${states.map(([name, r]) => `<li>${esc(`${name}, runs sans durée ou sans tokens donnés par Claude Code : ${number(unread(r))}.`)}</li>`).join('\n')}
</ul>
</main>
</body>
</html>
`
}

function html() {
  const read = (phase) => {
    const file = join(ASSETS, `prompt-audit-${phase}.json`)
    return existsSync(file) ? readJson(file) : null
  }
  const before = read('before')
  if (before === null) throw new Error('no prompt-audit-before.json: run before first')
  writeFileSync(join(ASSETS, 'prompt-audit.html'), renderHtml(before, read('after')))
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2]
  if (command === 'before' || command === 'after') await measure(command)
  else if (command === 'static') console.log(JSON.stringify(await measureStatic('static'), null, 2))
  else if (command === 'html') html()
  else throw new Error('usage: prompt-measure.mjs before|after|static|html')
}

import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Never the person's Claude Code: its plugin files read from an empty folder, its program this very `node`, which runs
// the scratch repository's own file `plugin` for `claude plugin …`.
const emptyConfig = mkdtempSync(join(tmpdir(), 'rebuild-config-'))
after(() => rmSync(emptyConfig, { recursive: true, force: true }))
const envWith = (config) => ({ ...process.env, CLAUDE_CONFIG_DIR: config, CLAUDE_BIN: process.execPath })

// A scratch copy, so that `root` is the temp dir: never this checkout's real builds.
function scratch(holdAgeMs) {
  const dir = mkdtempSync(join(tmpdir(), 'rebuild-'))
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(fileURLToPath(new URL('rebuild-dist.mjs', import.meta.url)), join(dir, 'scripts/rebuild-dist.mjs'))
  const local = join(dir, '.claude/local')
  mkdirSync(local, { recursive: true })
  writeFileSync(join(dir, 'VERSION'), '0.5\n')
  const hold = join(local, 'rebuild.hold')
  writeFileSync(hold, '')
  const at = new Date(Date.now() - holdAgeMs)
  utimesSync(hold, at, at)
  const run = () => spawnSync('node', ['scripts/rebuild-dist.mjs'], { cwd: dir, env: envWith(emptyConfig), encoding: 'utf8' })
  return { local, run, done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
}

test('a fresh hold: rebuild.pending recorded, nothing built', () => {
  const s = scratch(60_000)
  try {
    assert.equal(s.run().status, 0)
    assert.equal(existsSync(join(s.local, 'rebuild.pending')), true)
    for (const f of ['rebuild.lock', 'rebuild.log', 'rebuild-state.json']) assert.equal(existsSync(join(s.local, f)), false, f)
  } finally { s.done() }
})

test('a hold older than 2 hours is ignored: the build runs', async () => {
  const s = scratch(3 * 3600_000)
  try {
    assert.equal(s.run().status, 0)
    const log = join(s.local, 'rebuild.log')
    const end = Date.now() + 20_000
    // The detached build finds no node_modules and skips each target, then frees its lock.
    while (!(existsSync(log) && readFileSync(log, 'utf8').includes('desktop: skipped') && !existsSync(join(s.local, 'rebuild.lock')))) {
      assert.ok(Date.now() < end, 'the build never ran')
      await new Promise((r) => setTimeout(r, 100))
    }
  } finally { s.done() }
})

// `app` FR-22: a scratch repository whose web build fails, then succeeds; api and desktop skipped (no node_modules).
function failingWeb() {
  const dir = mkdtempSync(join(tmpdir(), 'rebuild-'))
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(fileURLToPath(new URL('rebuild-dist.mjs', import.meta.url)), join(dir, 'scripts/rebuild-dist.mjs'))
  mkdirSync(join(dir, 'web/node_modules'), { recursive: true })
  writeFileSync(join(dir, 'VERSION'), '0.5\n')
  writeFileSync(join(dir, '.gitignore'), '.claude/\nnode_modules/\n')
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'utf8' })
  const commitBuild = (script) => {
    writeFileSync(join(dir, 'web/package.json'), JSON.stringify({ scripts: { build: script } }))
    git('add', '.')
    git('commit', '-q', '-m', 'c')
  }
  git('init', '-q', '-b', 'main')
  const run = () => spawnSync('node', ['scripts/rebuild-dist.mjs', '--run'], { cwd: dir, env: envWith(emptyConfig), encoding: 'utf8' })
  const state = () => JSON.parse(readFileSync(join(dir, '.claude/local/rebuild-state.json'), 'utf8'))
  return { commitBuild, run, state, done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
}

test('a failed build records its exit code and last lines, cleared by the next success', () => {
  const s = failingWeb()
  try {
    s.commitBuild(`node -e "console.log('\\u001b[31mtranspiling\\u001b[39m'); console.error('src/a.ts(1,1): error TS2322: bad'); process.exit(2)"`)
    assert.equal(s.run().status, 0)
    const failed = s.state().pending.web
    assert.equal(failed.reason, 'failed')
    assert.equal(failed.failure.exitCode, 2)
    assert.ok(!Number.isNaN(Date.parse(failed.failure.at)))
    assert.ok(failed.failure.lines.includes('src/a.ts(1,1): error TS2322: bad'), failed.failure.lines.join('\n'))
    assert.ok(failed.failure.lines.includes('transpiling'), 'ANSI escapes stripped')
    assert.ok(!failed.failure.lines.some((l) => l.includes('web: building')), 'its own log lines left out')

    s.commitBuild('node -e "process.exit(0)"')
    assert.equal(s.run().status, 0)
    assert.equal(s.state().pending.web, undefined)
  } finally { s.done() }
})

// `project` BR-43: a scratch checkout holding the « selo » marketplace (p developed in 1.10.0) and a config folder where p
// is installed, for the person and for each of `projects` (a folder of the checkout, made unless `gone`); its fake `claude`
// notes its arguments and folder and, unless `broken` exists there, installs the developed version at that scope and folder;
// where `folder-read` exists, it says so of p as Claude Code does and leaves the version as it is. A project's `q` is the
// version of q installed there, which the fake never moves.
function pluginsRepo({ installed = '1.9.0', scope = 'user', source, projects = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rebuild-'))
  const config = join(dir, 'config')
  const write = (f, text) => {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), typeof text === 'string' ? text : JSON.stringify(text))
  }
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(fileURLToPath(new URL('rebuild-dist.mjs', import.meta.url)), join(dir, 'scripts/rebuild-dist.mjs'))
  write('VERSION', '0.5\n')
  write('.claude-plugin/marketplace.json', { name: 'selo', plugins: [{ name: 'p', source: './plugins/p' }, { name: 'q', source: './plugins/q' }] })
  write('plugins/p/.claude-plugin/plugin.json', { name: 'p', version: '1.10.0' })
  write('plugins/q/.claude-plugin/plugin.json', { name: 'q', version: '1.0.0' })
  const entries = projects.map((p) => ({ scope: p.scope ?? 'project', projectPath: join(dir, p.folder), version: p.version ?? '1.9.0' }))
  const qs = projects.filter((p) => p.q).map((p) => ({ scope: 'project', projectPath: join(dir, p.folder), version: p.q }))
  const install = (version) => write('config/plugins/installed_plugins.json', { version: 2, plugins: { 'p@selo': [...entries, { scope, version }], 'q@selo': qs, 'other@else': [{ scope: 'user', version: '0.1.0' }] } })
  install(installed)
  write('config/plugins/known_marketplaces.json', { selo: { source: source ?? { source: 'directory', path: dir } } })
  const claude = `const fs = require('node:fs')
const path = require('node:path')
const config = process.env.CLAUDE_CONFIG_DIR
const folder = path.relative(path.dirname(config), process.cwd())
fs.appendFileSync(path.join(config, '..', 'calls'), process.argv.slice(2).join(' ') + (folder && ' in ' + folder) + '\\n')
if (process.argv[3] === 'p@selo' && fs.existsSync('folder-read')) {
  console.log('p is read from its folder, C:\\\\selo\\\\plugins\\\\p: nothing to update. Edits there take effect at the next session start or /reload-plugins.')
  if (!fs.existsSync('broken')) { console.log('p is already at the latest version (1.10.0).'); process.exit(0) }
}
if (fs.existsSync('broken')) { console.error('no network'); process.exit(3) }
if (process.argv[2] === 'update') {
  const file = config + '/plugins/installed_plugins.json'
  const list = JSON.parse(fs.readFileSync(file, 'utf8'))
  const scope = process.argv[5]
  for (const i of list.plugins[process.argv[3]]) if (i.version === '1.9.0' && i.scope === scope && (scope === 'user' || i.projectPath === process.cwd())) i.version = '1.10.0'
  fs.writeFileSync(file, JSON.stringify(list))
}
`
  write('plugin', claude)
  for (const p of projects) if (!p.gone) write(join(p.folder, 'plugin'), claude)
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  const run = () => spawnSync('node', ['scripts/rebuild-dist.mjs', '--run'], { cwd: dir, env: envWith(config), encoding: 'utf8' })
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '')
  const pending = () => JSON.parse(read('.claude/local/rebuild-state.json')).pending.plugins
  return { write, install, run, read, pending, remove: (f) => rmSync(join(dir, f)), done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
}

test('an installed plugin behind the developed one is updated from the marketplace, versions compared as numbers', () => {
  const s = pluginsRepo()
  try {
    assert.equal(s.run().status, 0)
    assert.equal(s.read('calls'), 'marketplace update selo\nupdate p@selo --scope user\n')
    assert.equal(s.pending(), undefined)
    s.run()
    assert.equal(s.read('calls').split('\n').length, 3, 'up to date: nothing run again')
  } finally { s.done() }
})

test('equal, newer, not installed for the person, or another marketplace source: nothing run', () => {
  for (const options of [{ installed: '1.10.0' }, { installed: '2.0.0' }, { scope: 'project' }, { source: { source: 'github', repo: 'a/b' } }, { source: { source: 'directory', path: tmpdir() } }]) {
    const s = pluginsRepo(options)
    try {
      assert.equal(s.run().status, 0)
      assert.equal(s.read('calls'), '', JSON.stringify(options))
      assert.equal(s.pending(), undefined)
      if (options.source) assert.match(s.read('.claude/local/rebuild.log'), /plugins: skipped/)
    } finally { s.done() }
  }
})

// The bug of ticket #312: the person's installation updated, the project's left behind, no failure said.
test('a project installation behind is updated from its own folder, the person up to date or not', () => {
  for (const installed of ['1.9.0', '1.10.0']) {
    const s = pluginsRepo({ installed, projects: [{ folder: 'app' }, { folder: 'lib', scope: 'local' }, { folder: 'new', version: '1.10.0' }] })
    try {
      assert.equal(s.run().status, 0)
      const user = installed === '1.9.0' ? 'update p@selo --scope user\n' : ''
      assert.equal(s.read('calls'), `marketplace update selo\nupdate p@selo --scope project in app\nupdate p@selo --scope local in lib\n${user}`)
      assert.ok(!s.read('config/plugins/installed_plugins.json').includes('1.9.0'))
      assert.equal(s.pending(), undefined)
      s.run()
      assert.equal(s.read('calls').match(/marketplace/g).length, 1, 'up to date: nothing run again')
    } finally { s.done() }
  }
})

test('an installation whose folder is gone is left alone: the others updated, no failure', () => {
  const s = pluginsRepo({ projects: [{ folder: 'gone', gone: true }, { folder: 'app' }] })
  try {
    s.run()
    assert.equal(s.read('calls'), 'marketplace update selo\nupdate p@selo --scope project in app\nupdate p@selo --scope user\n')
    assert.equal(s.pending(), undefined)
  } finally { s.done() }
  const alone = pluginsRepo({ installed: '1.10.0', projects: [{ folder: 'gone', gone: true }] })
  try {
    alone.run()
    assert.equal(alone.read('calls'), '')
    assert.equal(alone.pending(), undefined)
  } finally { alone.done() }
})

test('a project installation that cannot be updated is recorded with its folder, the others updated', () => {
  const s = pluginsRepo({ projects: [{ folder: 'app' }, { folder: 'lib' }] })
  try {
    s.write('app/broken', '')
    s.run()
    const { failure } = s.pending()
    assert.equal(failure.exitCode, 3)
    const still = failure.lines.filter((l) => l.includes('still installed'))
    assert.equal(still.length, 1, still.join('\n'))
    assert.match(still[0], /^p: 1\.9\.0 still installed in .*app, 1\.10\.0 developed$/)
    s.remove('app/broken')
    s.run()
    assert.equal(s.pending(), undefined)
  } finally { s.done() }
})

// The bug of ticket #313: a worktree's installation read from the marketplace's folder, its entry left behind by an update that succeeds.
test('an installation Claude Code reads from the marketplace folder is no failure, an earlier one cleared', () => {
  const s = pluginsRepo({ projects: [{ folder: 'app' }, { folder: 'tree' }] })
  try {
    s.write('tree/broken', '')
    s.run()
    assert.equal(s.pending().reason, 'failed')
    s.remove('tree/broken')
    s.write('tree/folder-read', '')
    s.run()
    assert.equal(s.pending(), undefined)
    assert.equal(s.read('config/plugins/installed_plugins.json').match(/1\.9\.0/g).length, 1, 'its entry stays behind')
    s.run()
    assert.equal(s.pending(), undefined, 'nor at the next commit')
  } finally { s.done() }
})

test('beside an installation read from the marketplace folder, a real failure is still recorded, alone', () => {
  const s = pluginsRepo({ projects: [{ folder: 'app' }, { folder: 'tree' }] })
  try {
    s.write('tree/folder-read', '')
    s.write('app/broken', '')
    s.run()
    const still = () => s.pending().failure.lines.filter((l) => l.includes('still installed'))
    assert.equal(still().length, 1, still().join('\n'))
    assert.match(still()[0], /in .*app, /)
    s.remove('app/broken')
    s.write('tree/broken', '')
    s.run()
    assert.equal(s.pending().failure.exitCode, 3, 'an update that fails is a failure, whatever it says')
    assert.match(still()[0], /in .*tree, /)
  } finally { s.done() }
})

test('two plugins behind in one folder: the one read from the marketplace folder does not hide the other left behind', () => {
  const s = pluginsRepo({ projects: [{ folder: 'tree', q: '0.9.0' }] })
  try {
    s.write('tree/folder-read', '')
    s.run()
    const { failure } = s.pending()
    assert.equal(failure.exitCode, 0)
    const still = failure.lines.filter((l) => l.includes('still installed'))
    assert.equal(still.length, 1, still.join('\n'))
    assert.match(still[0], /^q: 0\.9\.0 still installed in .*tree, 1\.0\.0 developed$/)
  } finally { s.done() }
})

test('a failed plugin update is recorded with its output, the builds going on, then tried again and cleared', () => {
  const s = pluginsRepo()
  try {
    s.write('broken', '')
    assert.equal(s.run().status, 0)
    const { reason, failure } = s.pending()
    assert.equal(reason, 'failed')
    assert.equal(failure.exitCode, 3)
    assert.ok(failure.lines.includes('no network'), failure.lines.join('\n'))
    assert.match(failure.lines.at(-1), /p: 1\.9\.0 still installed, 1\.10\.0 developed/)
    assert.match(s.read('.claude/local/rebuild.log'), /desktop: skipped/)

    s.remove('broken')
    s.run()
    assert.equal(s.pending(), undefined)
  } finally { s.done() }
})

test('an update that exits 0 and leaves the plugin behind is a failure; an unreadable plugin file too', () => {
  const s = pluginsRepo({ installed: '1.8.0' })
  try {
    s.run()
    assert.equal(s.pending().failure.exitCode, 0)
    s.write('config/plugins/installed_plugins.json', '{')
    assert.equal(s.run().status, 0)
    assert.equal(s.pending().failure.exitCode, null)
    assert.match(s.read('.claude/local/rebuild.log'), /desktop: skipped/)
  } finally { s.done() }
})

test('held during a landing: no plugin updated', () => {
  const s = pluginsRepo()
  try {
    s.write('.claude/local/rebuild.hold', '')
    s.run()
    assert.equal(s.read('calls'), '')
    assert.ok(s.read('.claude/local/rebuild.hold') === '')
  } finally { s.done() }
})

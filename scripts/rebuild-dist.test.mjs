import '../plugins/selo-flow/tests/long-temp.mjs'
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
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

// A scratch repository with api and web, their node_modules there; the `npm` and `npx` of its PATH are a fake that notes
// each call, then runs the component's own `on-install.mjs` or `on-build.mjs`, none succeeding at once. No desktop folder.
function builds() {
  const dir = mkdtempSync(join(tmpdir(), 'rebuild-'))
  const write = (f, text) => {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  write('scripts/rebuild-dist.mjs', readFileSync(new URL('rebuild-dist.mjs', import.meta.url)))
  write('VERSION', '0.5\n')
  write('.gitignore', '.claude/\nnode_modules/\nbin/\ncalls\nseen-*\n')
  write('bin/fake.mjs', `import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { pathToFileURL } from 'node:url'
const args = process.argv.slice(2)
const isInstall = args[0] === 'install'
appendFileSync('../calls', basename(process.cwd()) + ' ' + (isInstall ? args.join(' ') : 'build') + '\\n')
const hook = isInstall ? 'on-install.mjs' : 'on-build.mjs'
if (existsSync(hook)) await import(pathToFileURL(hook).href)
if (isInstall) {
  mkdirSync('node_modules', { recursive: true })
  writeFileSync('node_modules/.package-lock.json', '')
}
`)
  for (const name of ['npm', 'npx']) {
    write(`bin/${name}.cmd`, '@node "%~dp0fake.mjs" %*\r\n')
    write(`bin/${name}`, '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n')
    chmodSync(join(dir, 'bin', name), 0o755)
  }
  for (const name of ['api', 'web']) {
    write(`${name}/package-lock.json`, '1')
    write(`${name}/node_modules/.package-lock.json`, '')
  }
  // `Path` on Windows: a second key beside it would be ignored.
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH')
  const env = { ...envWith(emptyConfig), [pathKey]: join(dir, 'bin') + delimiter + process.env[pathKey] }
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir, encoding: 'utf8' }).stdout.trim()
  const commit = () => {
    git('add', '.')
    git('commit', '-q', '-m', 'c')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '')
  return {
    write, commit, read,
    path: (f) => join(dir, f),
    // A lockfile landed a minute after the last install.
    lock: (name, text) => {
      write(`${name}/package-lock.json`, text)
      const old = new Date(Date.now() - 60_000)
      utimesSync(join(dir, name, 'node_modules/.package-lock.json'), old, old)
    },
    remove: (f) => rmSync(join(dir, f), { recursive: true }),
    run: (...args) => assert.equal(spawnSync('node', ['scripts/rebuild-dist.mjs', '--run', ...args], { cwd: dir, env, encoding: 'utf8' }).status, 0),
    calls: (name) => read('calls').split('\n').filter((l) => l.startsWith(`${name} `)).map((l) => l.slice(name.length + 1)),
    state: () => JSON.parse(read('.claude/local/rebuild-state.json')),
    log: () => read('.claude/local/rebuild.log'),
    done: () => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  }
}

test('a changed lockfile: its packages installed, then the build, the other component left alone', () => {
  const s = builds()
  try {
    s.commit()
    s.run()
    assert.deepEqual([s.calls('api'), s.calls('web')], [['build'], ['build']], 'nothing to install')
    s.lock('web', '2')
    const head = s.commit()
    s.run()
    assert.deepEqual([s.calls('api'), s.calls('web')], [['build'], ['build', 'install --no-save', 'build']])
    assert.equal(s.state().web, head)
    assert.equal(s.state().pending.web, undefined)
    s.run()
    assert.equal(s.calls('web').length, 3, 'nothing run again')
  } finally { s.done() }
})

test('packages already installed by hand are not installed again; a component with none gets them', () => {
  const s = builds()
  try {
    s.commit()
    s.run()
    s.lock('web', '2')
    s.write('web/node_modules/.package-lock.json', '2')
    s.write('api/a.ts', '')
    s.remove('api/node_modules')
    s.commit()
    s.run()
    assert.deepEqual([s.calls('api'), s.calls('web')], [['build', 'install --no-save', 'build'], ['build', 'build']])
  } finally { s.done() }
})

test('an install that fails: the target waits with its output, its build not run, the other built; the next one clears it', () => {
  const s = builds()
  try {
    const first = s.commit()
    s.run()
    s.lock('web', '2')
    s.write('web/on-install.mjs', "console.error('npm error code E404'); process.exit(7)")
    s.write('api/a.ts', '')
    const head = s.commit()
    s.run()
    assert.deepEqual(s.calls('web'), ['build', 'install --no-save'])
    const { pending, api, web } = s.state()
    assert.deepEqual([api, web], [head, first])
    assert.equal(pending.web.reason, 'install')
    assert.equal(pending.web.failure.exitCode, 7)
    assert.deepEqual(pending.web.failure.lines, ['npm error code E404'])
    assert.match(s.log(), /npm error code E404\n\S+ web: skipped/)
    s.write('web/on-install.mjs', '')
    s.run()
    assert.equal(s.state().pending.web, undefined)
    assert.equal(s.state().web, head)
  } finally { s.done() }
})

test('--force installs what a lockfile changed, and nothing when the packages are current', () => {
  const s = builds()
  try {
    s.commit()
    s.run()
    s.lock('web', '2')
    s.commit()
    s.run('--force')
    assert.deepEqual([s.calls('api'), s.calls('web')], [['build', 'build'], ['build', 'install --no-save', 'build']])
    s.run('--force')
    assert.deepEqual(s.calls('web').slice(3), ['build'])
  } finally { s.done() }
})

test("--force writes the api's dist whole again: what tsc remembers of its last build is removed, never by a plain run", () => {
  const s = builds()
  try {
    s.write('api/dist/.tsbuildinfo', 'x')
    s.write('api/dist/a.js', 'x')
    s.commit()
    s.run()
    assert.equal(s.read('api/dist/.tsbuildinfo'), 'x')
    s.run('--force')
    assert.deepEqual([s.read('api/dist/.tsbuildinfo'), s.read('api/dist/a.js')], ['', 'x'])
  } finally { s.done() }
})

test('a lockfile landed during an install is installed too', () => {
  const s = builds()
  try {
    s.commit()
    s.run()
    s.lock('web', '2')
    s.write('web/on-install.mjs', "import { readFileSync, writeFileSync } from 'node:fs'\nif (readFileSync('package-lock.json', 'utf8') === '2') writeFileSync('package-lock.json', '3')")
    s.commit()
    s.run()
    assert.deepEqual(s.calls('web'), ['build', 'install --no-save', 'install --no-save', 'build'])
  } finally { s.done() }
})

// Each build waits for the other to have started: one after the other, the first would give up.
const meet = (own, other) => `import { existsSync, writeFileSync } from 'node:fs'
writeFileSync('../seen-${own}', '')
const end = Date.now() + 15_000
while (!existsSync('../seen-${other}')) {
  if (Date.now() > end) { console.error('${other} never started'); process.exit(9) }
  await new Promise((r) => setTimeout(r, 20))
}
`

test('api and web are built side by side; the one that fails leaves the other done, their output apart in the log', () => {
  const s = builds()
  try {
    s.write('api/on-build.mjs', `${meet('api', 'web')}console.log('api one'); await new Promise((r) => setTimeout(r, 200)); console.log('api two'); process.exit(2)`)
    s.write('web/on-build.mjs', `${meet('web', 'api')}console.log('web one'); await new Promise((r) => setTimeout(r, 200)); console.log('web two')`)
    const head = s.commit()
    s.run()
    const { pending, versions, api, web } = s.state()
    assert.deepEqual([api, web, versions], [undefined, head, { web: '0.5' }])
    assert.equal(pending.web, undefined)
    assert.equal(pending.api.reason, 'failed')
    assert.equal(pending.api.failure.exitCode, 2)
    assert.deepEqual(pending.api.failure.lines, ['api one', 'api two'])
    assert.match(s.log(), /api one\napi two\n\S+ api: FAILED \(exit 2\)/)
    assert.match(s.log(), /web one\nweb two\n\S+ web: done/)
  } finally { s.done() }
})

// The first web build lands a commit that changes the api, whose hook runs the script; `more` runs in that build too.
const landing = (more = '') => `import { existsSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
if (!existsSync('../seen-landing')) {
  writeFileSync('../seen-landing', '')
  writeFileSync('../api/landed.ts', '')
  spawnSync('git', ['add', '.'], { cwd: '..' })
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'landed'], { cwd: '..' })
  ${more}
  spawnSync('node', ['scripts/rebuild-dist.mjs', '--run'], { cwd: '..' })
}
`

test('a landing during the builds: one more round, on its commit, for what it changed alone', () => {
  const s = builds()
  try {
    s.write('web/on-build.mjs', landing())
    const first = s.commit()
    s.run()
    assert.deepEqual([s.calls('api'), s.calls('web')], [['build', 'build'], ['build']])
    assert.equal(s.state().web, first)
    assert.notEqual(s.state().api, first)
    assert.equal(s.read('.claude/local/rebuild.pending') + s.read('.claude/local/rebuild.lock'), '')
  } finally { s.done() }
})

test('a landing that holds the rebuild during the builds: no other round, the call kept for its end', () => {
  const s = builds()
  try {
    s.write('web/on-build.mjs', landing("writeFileSync('../.claude/local/rebuild.hold', '')"))
    const first = s.commit()
    s.run()
    assert.deepEqual([s.calls('api'), s.calls('web')], [['build'], ['build']])
    assert.equal(s.state().api, first)
    assert.ok(existsSync(s.path('.claude/local/rebuild.pending')))
    assert.ok(!existsSync(s.path('.claude/local/rebuild.lock')))
  } finally { s.done() }
})

// The real npm, offline: a lockfile behind its package.json, which a plain `npm install` would rewrite.
test('`npm install --no-save` installs what package.json names and leaves the lockfile as it is', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rebuild-'))
  try {
    mkdirSync(join(dir, 'dep'))
    writeFileSync(join(dir, 'dep/package.json'), JSON.stringify({ name: 'dep', version: '1.0.0' }))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { dep: 'file:dep' } }))
    const lock = JSON.stringify({ name: 'app', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'app', version: '1.0.0' } } })
    writeFileSync(join(dir, 'package-lock.json'), lock)
    const npm = spawnSync('npm install --no-save', { cwd: dir, shell: true, encoding: 'utf8', env: { ...process.env, npm_config_offline: 'true', npm_config_audit: 'false' } })
    assert.equal(npm.status, 0, npm.stderr)
    assert.ok(existsSync(join(dir, 'node_modules/dep/package.json')))
    assert.equal(readFileSync(join(dir, 'package-lock.json'), 'utf8'), lock)
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
})

// Kept elsewhere, tsc would emit nothing into a `dist` removed since.
test("tsc's incremental state of the api lies in the folder it describes", () => {
  const { compilerOptions } = JSON.parse(readFileSync(new URL('../api/tsconfig.build.json', import.meta.url), 'utf8'))
  assert.equal(compilerOptions.incremental, true)
  assert.match(compilerOptions.tsBuildInfoFile, new RegExp(`^${compilerOptions.outDir}/`))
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

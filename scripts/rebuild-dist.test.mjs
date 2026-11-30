import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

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
  const run = () => spawnSync('node', ['scripts/rebuild-dist.mjs'], { cwd: dir, encoding: 'utf8' })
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

// `session` BR-65: --check runs each target's own tsc, a failure exits 1, a target not installed is no failure.
test('--check exits 1 on a failed typecheck and skips a target not installed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rebuild-'))
  try {
    mkdirSync(join(dir, 'scripts'))
    copyFileSync(fileURLToPath(new URL('rebuild-dist.mjs', import.meta.url)), join(dir, 'scripts/rebuild-dist.mjs'))
    const tsc = join(dir, 'api/node_modules/typescript/bin')
    mkdirSync(tsc, { recursive: true })
    writeFileSync(join(tsc, 'tsc'), 'process.exit(process.argv.includes("--noEmit") ? 1 : 0)\n')
    const run = () => spawnSync('node', ['scripts/rebuild-dist.mjs', '--check'], { cwd: dir, encoding: 'utf8' })
    let r = run()
    assert.equal(r.status, 1)
    assert.match(r.stdout, /api: FAILED/)
    assert.match(r.stdout, /web: not checked/)
    writeFileSync(join(tsc, 'tsc'), 'process.exit(0)\n')
    r = run()
    assert.equal(r.status, 0)
    assert.match(r.stdout, /api: ok/)
    assert.equal(existsSync(join(dir, '.claude')), false, 'nothing written')
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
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
  const run = () => spawnSync('node', ['scripts/rebuild-dist.mjs', '--run'], { cwd: dir, encoding: 'utf8' })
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

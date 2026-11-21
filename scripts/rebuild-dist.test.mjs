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

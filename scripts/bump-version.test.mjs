import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nextVersion, dateChangelog } from './bump-version.mjs'

const log = (h) => `# Changelog\n\n## 0.5 — 2026-11-18\n\n- a\n\n${h}\n\n- b\n\n## 0.3 — 2026-11-18\n`

test('minor, major, 0.9 -> 0.10', () => {
  assert.equal(nextVersion('0.4\n', 'minor'), '0.5')
  assert.equal(nextVersion('0.3', 'major'), '1.0')
  assert.equal(nextVersion('0.9', 'minor'), '0.10')
})

test('Unreleased is renamed in place', () => {
  const out = dateChangelog(log('## Unreleased'), '0.6', '2026-11-19')
  assert.match(out, /## 0\.6 — 2026-11-19/)
  assert.doesNotMatch(out, /Unreleased/)
})

test('already dated heading passes unchanged', () => {
  const text = log('## 0.6 — 2026-11-18')
  assert.equal(dateChangelog(text, '0.6', '2026-11-19'), text)
})

test('refuses a missing heading or a second Unreleased', () => {
  assert.throws(() => dateChangelog(log('## 0.4 — 2026-11-18'), '0.6', 'd'), /no "## 0.6/)
  assert.throws(() => dateChangelog(`${log('## Unreleased')}\n## Unreleased\n`, '0.6', 'd'), /still has/)
})

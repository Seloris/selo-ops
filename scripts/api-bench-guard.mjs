// Loaded in the API `api-bench.mjs` starts, before any of its code: nothing it does leaves the bench. The writes outside
// the bench's folder are refused by Node's own permission model, on the command line; here, the rest: any program but git
// reading, any connection it opens, any process it would end. A refused program fails as one that is not installed.
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { constants } from 'node:fs'
import net from 'node:net'
import { basename } from 'node:path'

const READING = new Set(['blame', 'cat-file', 'check-ignore', 'diff', 'for-each-ref', 'log', 'ls-files', 'ls-tree', 'merge-base', 'rev-list', 'rev-parse', 'show', 'status'])
const WITH_VALUE = new Set(['-c', '-C'])

// `args`: those after the program's name. An option before the verb that is not known here refuses the call.
export function isReadingGit(file, args) {
  if (!/^git(\.exe)?$/i.test(basename(file))) return false
  let i = 0
  while (args[i]?.startsWith('-')) {
    if (WITH_VALUE.has(args[i])) i += 2
    else if (/^--(no-pager|no-optional-locks|literal-pathspecs)$/.test(args[i])) i += 1
    else return false
  }
  const [verb, ...rest] = args.slice(i)
  if (rest.some((a) => /^--(output|ext-diff|textconv)\b/.test(a))) return false
  return READING.has(verb) || (verb === 'worktree' && rest[0] === 'list')
}

function guard() {
  const { spawn } = childProcess.ChildProcess.prototype
  childProcess.ChildProcess.prototype.spawn = function (options) {
    // `args` starts with the program's own name.
    return spawn.call(this, isReadingGit(options.file, (options.args ?? []).slice(1)) ? options : { ...options, file: 'refused-by-api-bench' })
  }
  for (const name of ['spawnSync', 'execSync', 'execFileSync']) childProcess[name] = () => { throw new Error('refused by api-bench') }
  net.Socket.prototype.connect = function () {
    process.nextTick(() => this.destroy(Object.assign(new Error('refused by api-bench'), { code: 'ECONNREFUSED' })))
    return this
  }
  const { kill } = process
  process.kill = (pid, signal) => {
    if (signal !== 0) throw Object.assign(new Error('refused by api-bench'), { code: 'EPERM' })
    return kill.call(process, pid, 0)
  }
  // The permission model takes it away; PGlite reads the file constants through it.
  process.binding = (name) => {
    if (name !== 'constants') throw new Error('refused by api-bench')
    return { fs: constants }
  }
  syncBuiltinESMExports()
  // The bench killed: this API would keep its copy open.
  process.on('disconnect', () => process.exit())
  process.on('message', () => process.send({ cpu: process.cpuUsage() }))
  process.channel?.unref()
}

if (process.env.API_BENCH_GUARD === '1') guard()

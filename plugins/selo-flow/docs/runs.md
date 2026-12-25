# The registry of runs: the files, a contract

What runs in a repository, who started it and how it ended: the files `scripts/run.mjs` writes, and Selo Ops reads and writes too. They sit under `{git-common-dir}/selo/`, one per repository whatever the worktree, never versioned, never sent elsewhere:

```
selo/
  slots.lock/pid                 the lock
  slots/{n}.json                 one per slot: the components of the checkout that holds it
  slots/{n}.demo.lock            the pid of the run that holds the slot's demo
  instance.json                  the one instance of a project with fixed ports: its turn, its loan, its places
  services/{name}.json           one per service of selo.yaml
  logs/{n}/{name}.{mode}.log     a component's output (.log.1: the previous one)
  logs/services/{name}.log       a service's output
```

## The rules

- **Fields are added, never renamed, never removed, never given another meaning.** A reader ignores the fields it does not know; a writer rewrites them as it read them. `v` is 2; a record without it is from before selo-flow 3.13.0: its new fields are absent. A record rewritten since gets `v: 2` but keeps its older entries as they were: whatever `v`, any field may be absent from an entry.
- **Nobody stops what it did not start, except an explicit `--stop`** (or its button in Selo Ops). A run that ends stops its own children only; a component or a service found running is reused.
- **Who asks for a stop records it**, not the supervisor or the keeper: under the lock, the exit with `asked: true` and `stoppedBy` is written, then the process tree is killed. A kill the system refuses takes the record back: the component or the service still runs. A supervisor that then sees the exit finds no entry of its own, a keeper finds `exitedAt`: neither writes anything. On a Ctrl+C the run is the one that asks, and it records after the kill: its children may have had the Ctrl+C first.
- **Every read-modify-write holds the lock.** A read alone needs none; a file that does not parse is being written: read it again.

## The lock

`slots.lock` is a folder: who creates it (`mkdir`, atomic) holds it, writes its pid in the file `pid` inside, and removes the folder when done. Taken: try again every 50 ms, for 15 s at most. Stale, so removed and taken over: the pid inside is dead, or the folder is older than 30 s. Hold it for one read-modify-write (a stop's: above), never while waiting for a server to answer.

## `slots/{n}.json`

```json
{
  "v": 2,
  "slot": 2,
  "root": "C:/WS/my-app",
  "pid": 4242,
  "boot": 1796300000000,
  "startedAt": "2026-12-03T10:00:00.000Z",
  "stoppedAt": null,
  "components": [
    {
      "name": "api", "mode": "dev", "url": "http://localhost:3020", "pid": 4250,
      "startedAt": "2026-12-03T10:00:01.000Z", "readyAt": null, "supervisor": 4242,
      "startedBy": { "kind": "session", "sessionId": "19ab1560-…" },
      "log": "C:/WS/my-app/.git/selo/logs/2/api.dev.log"
    }
  ],
  "exited": [
    {
      "name": "web", "mode": "dev", "url": "http://localhost:4220",
      "startedAt": "…", "exitedAt": "…", "exitCode": 1, "asked": false,
      "startedBy": { "kind": "terminal" }, "log": "…"
    }
  ]
}
```

- `root`: the project's root, absolute, forward slashes, drive letter upper case. `pid`: the run that took the slot. `boot`: when the machine booted, in ms; a record more than 2 minutes away from the current boot is dead, whatever its pids.
- **Live:** `stoppedAt` null, the same boot, and `pid` or the pid of one component alive.
- `components`: what runs, or is starting. `mode`: `dev` or `demo`. `pid`: the head of the component's process tree, killed with its tree (on POSIX, the leader of its process group); while the component waits to be spawned, the pid of its supervisor, which a `--stop` then kills: a supervisor that must survive a `--stop` (Selo Ops) spawns first and writes the real pid. `supervisor`: the process that holds the component and records its exit. `startedAt`: its spawn. `readyAt`: its url's first answer, null before.
- `startedBy.kind`: `selo-ops` (the caller set `SELO_STARTED_BY=selo-ops`, which wins), `session` (`CLAUDE_CODE_SESSION_ID`, the `session_id` of the hooks; a subagent carries its parent session's), else `terminal`.
- `exited`: the last exit of each `name` + `mode`, a separate list so every entry of `components` is a running one. It goes when that component starts again on the slot, and when another root takes the slot. `exitCode`: the code, or `"signal"`: killed, or ended with its supervisor gone, its code never seen; `exitedAt` is then when it was noticed. `asked`: true for a stop asked for (`--stop`, Ctrl+C), false for anything else: a crash, an exit before the first answer, a wait that timed out, a component stopped because another one failed to start. `stoppedBy`: who asked, in the form of `startedBy` and read the same way, always there when `asked` is true, never when it is false. A `--stop` of a component that has not answered yet, spawned or not, ends its run: the others that run holds carry the same `asked: true` and `stoppedBy`, but one that had already crashed, recorded as a crash. A component never spawned leaves no entry.

## `instance.json`

Only on a project whose `selo.yaml` says `fixed_ports: true`: its app runs once for all its checkouts, so a browser test waits its turn. `scripts/instance.mjs` alone writes it, under the lock (its header lists its commands and exit codes); Selo Ops reads it and runs those commands. `instance.mjs status` prints it settled, with the `holder`; no file, or a field absent: nobody holds nor waits by turn.

```json
{
  "v": 1,
  "turn": { "sessionId": "19ab1560-…", "root": "C:/WS/my-app/.claude/worktrees/due-date", "since": "…", "given": "selo-ops", "rank": 0, "waitedSince": "…" },
  "tested": { "branch": "report", "since": "…" },
  "loan": {
    "from": { "kind": "branch", "branch": "report", "worktree": "report", "root": "C:/WS/my-app", "since": "…" },
    "to": "19ab1560-…", "by": "selo-ops", "since": "…", "returningSince": "…",
    "servers": [{ "name": "api", "mode": "dev" }]
  },
  "places": [
    { "kind": "session", "sessionId": "7c01d2aa-…", "root": "C:/WS/my-app/.claude/worktrees/filters", "since": "…" },
    { "kind": "branch", "branch": "report", "worktree": "report", "root": "C:/WS/my-app", "since": "…" }
  ]
}
```

- **Who holds it**, the first that applies: `session`, the `turn`; the lender, a `loan` not given back yet (`isReturning`); `app`, the live run of slot 0, when it is another checkout's than the branch under test; `branch`, the branch under test in the main checkout (registered in `landings/`), its app running or not, `tested` or no record at all, unless it has a place; `app`, any other live run of slot 0; `foreign`, a program that answers on the project's ports with no record. A branch's or an app's own checkout is not kept waiting by it.
- `turn`: one browser test, from the moment it is given, before any server runs. `given`: `claim` (it was free), `selo-ops` (its place came, or the person's click), `session` (the person's yes in the session). `rank`, `waitedSince`: the place it had. It ends with the session's own `run.mjs --stop` once nothing runs, a start that failed, or `instance.mjs release`: the servers that session started since are stopped, no other. Before a component is stopped, its `pid` is proven its own, as a service's (below): one another process took since is recorded as gone, never killed.
- `loan`: the app stopped for a turn on the person's agreement; `servers`, those to start again in `from.root`. `returningSince`: the turn is over, only that checkout may start until its run ends the loan (or `returned` does). `by`: who starts them again, `selo-ops`, or `session`: the plugin itself, no Selo Ops being there. Dropped when the branch it came from left its test.
- `places`: in order of arrival, one per session or branch. Selo Ops gives the turns (`give`) once nobody holds the instance.
- **Void, dropped at the next step:** what names a branch the main checkout is no longer on; with no Selo Ops, the turn of a session no live Claude process runs (`~/.claude/sessions/`). Places are ignored while no Selo Ops answers.
- **Selo Ops is asked** `GET {SELO_OPS_URL}/v1/instance-queue?session={id}` → `{ "canResume": true }`: can it send this session its turn. Tried for 30 s while the connection is refused; no answer, a 404 (an older one) or another body: no Selo Ops. Only when somebody holds the instance or waits.

## `services/{name}.json`

```json
{
  "v": 2, "name": "azurite", "port": 10000, "pid": 5100, "boot": 1796300000000,
  "startedAt": "…", "readyAt": "…", "startedBy": { "kind": "selo-ops" },
  "log": "C:/WS/my-app/.git/selo/logs/services/azurite.log",
  "exitedAt": "…", "exitCode": 1, "asked": false
}
```

The last three come at its exit, with `stoppedBy` (as a component's) when `asked` is true; a service started again has none of them. **Live:** no `exitedAt`, the same boot, `pid` alive. Before it waits for a silent service, starts another or kills it, `run.mjs` also checks that the process of that `pid` started no later than 10 s after `startedAt`: one that started later took the pid since, and the service is gone. So `startedAt` is the spawn's time. `--status` does not make that check. A port that answers with no live record is a service started outside selo: reused, never stopped, not recorded.

`pid` is the service's **keeper**: a small process of `run.mjs`, detached from the run that started it, which holds the service's output and waits for its exit. It is what caps the log and writes `readyAt`, `exitedAt` and `exitCode` once the run is gone; the service is its child, so killing the tree of `pid` stops both. Another writer may record the service's own process there.

## Logs

Each line of stdout and stderr, in UTF-8. A log starts empty with its component or service, the previous one renamed `.log.1`; at 2 MB it is renamed the same way: two files of 2 MB at most. On Windows a reader that opens the log without sharing its deletion makes the rename fail: the log is then emptied, and that previous output is lost.

## `run.mjs --status`

`{ "slots": […], "services": […] }` on stdout: every record as it is in its file, plus `live`.

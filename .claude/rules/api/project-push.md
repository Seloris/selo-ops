---
description: "api — « Push »: a project's base branch pushed at the confirmed commit. Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.push*.ts"
  - "api/src/seed/demo.push.ts"
  - "api/test/projects/projects.push.*.ts"
---

# api — « Push »

`workbench` FR-86 to FR-88, `project` BR-80 to BR-82. The one place of Selo Ops that pushes, on `POST …/push` alone (`requireOrigin`): never call it from a tick, a launch or an agent's tool.

- `pushReach` of `createApp` has no default: `base-checkout` in `server.ts` alone; the tests and the demo pass `local-only`, where `GIT_ALLOW_PROTOCOL=file` makes git refuse any other transport.
- `projects.push.ts`: `state` reads git here, no network; `planOf` asks the remote (`ls-remote`, nothing fetched) and is read again by `push`, which compares it with what was shown. The explicit `{sha}:refs/heads/{branch}` and its options hold whatever the configuration says (mirror, `followTags`, submodules, signing).
- `projects.push.git.ts`: no prompt of any kind (`quietEnvOf`), the whole process tree ended on a timeout.
- `projects.push.messages.ts`, pure: git's and the hosts' words to a code. A new host's message: a line in its test first. Text from git reaches an answer or a log only through `withoutCredentials`.
- A refusal's last lines: the problem's `pushOutput`.
- Tests: the remote is a bare clone beside the repository; no fixture ever pushes. Trying a credential helper by hand: with a temporary `HOME`, since Git Credential Manager writes a host's provider into the global git configuration.

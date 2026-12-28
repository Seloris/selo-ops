---
description: "api — the orchestrators' and dev agents' tools relayed by the selo plugin's proxy. Use when changing the files it covers."
paths:
  - "api/src/features/agent-tools/**"
  - "api/src/features/launches/launches.{launcher,prompt}.ts"
  - "api/test/agent-tools/**"
---

# api — the agent tools

`session` BR-76, `dev-agent` BR-17 to BR-19, `ticket` BR-22, BR-23. The plugin's stdio proxy (`selo-ops` in its `.mcp.json`) knows no tool: it relays `GET /v1/agent-tools`. Claude Code names them `mcp__plugin_selo-flow_selo-ops__{tool}` (`SELO_OPS_TOOLS`).

- **The catalogue** is built from `AGENT_TOOLS`, each input `z.toJSONSchema` of a zod schema, an object at its top. `ALWAYS_LOADED_TOOLS`: the six loaded with the session, the others searched for. A recorded orchestrator, or a predecessor of a recorded dev agent (`devAgentAfterOf`), gets the orchestrator tools; a project's recorded dev agent `DEV_AGENT_TOOLS` too; any other caller an empty list, never an error. An unknown caller waits for the launches under way (`launches.settled`, 10 s at most): an orchestrator asks as it starts, before its record.
- **The caller** is the `X-Selo-Session-Id` header, not authenticated (loopback and the Host guard, `app` FR-14). `403 not_orchestrator`; `403 not_your_child` for a child not its own or archived; `403 not_dev_agent` for the ticket and merge tools, whose project is the one the caller is the dev agent of, never an argument.
- **A tool calls the service its HTTP route calls**, with the same refusals; those routes stay as they are for agents with the earlier instructions. A change of a tool must suit sessions that read the older catalogue: `list_children` stays a GET with `?archivedOffset=` because a proxy may have cached the catalogue; `chain_after` still reads `afterSessionId` beside `childId`.
- **The proxy** waits up to 30 s for an API that restarts, a POST never sent twice. It reads a 503 with `Retry-After` as the API not started yet: no route answers one of its own.
- **`SELO_OPS_URL`**, put by `createClaudeLauncher` in the env of every launch and resume, is the address the proxy reads (default `http://127.0.0.1:3900`), never `PORT`.
- `list_children`: the open children, long texts cut, `archivedCount`; `held` (`session` BR-81), each with a `heldId` read from its content (`heldIdOf`), so that a row stored before ids has one; `drop_held` `404 held_unknown`.
- A session's id in an input is `sessionRef`: one leading « @ » dropped at the parse (`session` BR-114), the published schema unchanged.
- **What may be read** (`read_conversation`, `list_sessions`): the free session attached to the caller (`embedded`); for a project's dev agent, any session whose folder its project holds (BR-18); for Selo Ops' own project's (BR-19, `seloOpsProjectId`: this API's checkout or its worktree's base, never a name nor a folder holding it), any listed project's. Else `403 not_your_child`, `not_your_project`.
- **Ticket tools:** `create_ticket` and `update_ticket` check the type's fiche (`400 field_outside_fiche`), the update on the ticket as read in the write; the person's `POST` does not. A `status` moves through `tickets.move` with no question (BR-29): `409 step_follows_session`, `status_retired`, `move_needs_choice` (a correction carries its text). A `size` given is saved as chosen. Writes answer `answerOf` alone.
- **Merge tools:** `land` goes through `launchLanding` or `launchTrain` (`landings.md`); `archive_merged_sessions` takes the web's « Archiver les sessions mergées » set (`mergedSessionsOf`, `session` BR-58: pinned ones, dev agents and the bug monitor out; a landing counts by `hasEnded`, its run's own end, since its archive's stop reads « Arrêtée »), each failure caught; `autoArchivedOf` narrows it to what the watch's tick archives by itself (`session` BR-119), read again before each archive (`archiveByItself`); `clean_worktrees` without `worktrees` only previews.
- The agent-tools schema is imported last by `scripts/export-openapi.ts`: it imports other features' schemas, whose routes keep their place in the document.
- The thread shows a tool's call with its target: `seloOpsTargetOf` of `sessions.conversation.ts`, to follow when a tool's input changes.

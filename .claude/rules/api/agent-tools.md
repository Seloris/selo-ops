---
description: "api — the orchestrators' and dev agents' tools relayed by the selo plugin's proxy. Use when changing the files it covers."
paths:
  - "api/src/features/agent-tools/**"
  - "api/src/features/launches/launches.launcher.ts"
  - "api/src/features/launches/launches.prompt.ts"
---

# api — the agent tools

- The tools of an orchestrator, a dev agent included (`session` BR-76, `src/features/agent-tools/`): `GET /v1/agent-tools` serves the catalogue (`{tools: [{name, description, inputSchema, method, path}]}`, built from `AGENT_TOOLS`, each input schema `z.toJSONSchema` of its zod schema, an object at its top), whole to a recorded orchestrator (`session_orchestrators`) or a predecessor of a recorded dev agent (`devAgentAfterOf`, `dev-agent` BR-05), empty to any other caller, never an error; an unknown caller waits for the launches under way (`launches.settled`, 10 s at most), so that an orchestrator asking as it starts finds its record. One route per tool under `/v1/agent-tools/{tool}` (`GET` for the two lists, `POST` with the arguments as JSON body), the caller read from the `X-Selo-Session-Id` header, not authenticated (loopback and the Host guard, `app` FR-14), `403 not_orchestrator` for any other caller, `403 not_your_child` for a child not the caller's own or archived; each calls the service the matching HTTP route calls, those routes unchanged for agents with the earlier instructions. The selo plugin's stdio proxy (`selo-ops` in its `.mcp.json`) knows no tool: it relays this catalogue, and Claude Code names the tools `mcp__plugin_selo-flow_selo-ops__{tool}` (`SELO_OPS_TOOLS`, the prefix the instructions give once). `createClaudeLauncher` puts the API's own address in the env of every `claude --bg` it runs, launch and resume, as `SELO_OPS_URL`, which the proxy reads (default `http://127.0.0.1:3900`), never `PORT`. The agent-tools schema is imported last by `scripts/export-openapi.ts`: it imports other features' schemas, whose routes keep their place in the document.

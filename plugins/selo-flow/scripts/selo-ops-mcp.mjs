#!/usr/bin/env node
// The selo-ops MCP server: a stdio proxy (JSON-RPC 2.0, one message per line) to Selo Ops' agent tools.
// It knows no tool: tools/list relays GET {base}/v1/agent-tools, tools/call sends the entry's method to {base}{path}.
// Base URL: SELO_OPS_URL (default http://127.0.0.1:3900, never PORT). Every request carries X-Selo-Session-Id
// from CLAUDE_CODE_SESSION_ID when it is set. Logs go to stderr only: stdout is the protocol.
import { createInterface } from "node:readline";

const base = (process.env.SELO_OPS_URL || "http://127.0.0.1:3900").replace(/\/+$/, "");
const session = process.env.CLAUDE_CODE_SESSION_ID;
let catalogue = null; // name -> {name, description, inputSchema, method, path}, from the last tools/list

const log = (msg) => process.stderr.write(`selo-ops-mcp: ${msg}\n`);
const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

function headers(extra = {}) {
  return session ? { "X-Selo-Session-Id": session, ...extra } : extra;
}

async function listTools() {
  const next = new Map();
  try {
    const res = await fetch(`${base}/v1/agent-tools`, { headers: headers(), signal: AbortSignal.timeout(30_000) }); // Selo Ops may hold it up to 10 s while a launch settles
    if (!res.ok) throw new Error(`GET /v1/agent-tools: HTTP ${res.status}`);
    const body = await res.json();
    for (const t of Array.isArray(body?.tools) ? body.tools : []) if (t?.name && t.path) next.set(t.name, t);
  } catch (e) {
    log(`no tool listed: ${e.cause?.message ?? e.message}`);
  }
  catalogue = next;
  return [...next.values()].map(({ name, description, inputSchema }) => ({
    name,
    description: description ?? "",
    inputSchema: inputSchema ?? { type: "object" },
  }));
}

async function callTool(tool, args = {}) {
  const method = (tool.method || "POST").toUpperCase();
  let url = `${base}${tool.path}`;
  const init = { method, headers: headers(), signal: AbortSignal.timeout(120_000) };
  if (method === "GET") {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(args ?? {})) {
      if (v != null) q.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
    if (q.size) url += (url.includes("?") ? "&" : "?") + q;
  } else {
    init.headers = headers({ "Content-Type": "application/json; charset=utf-8" });
    init.body = JSON.stringify(args ?? {});
  }
  try {
    const res = await fetch(url, init);
    const text = await res.text();
    return res.ok
      ? { content: [{ type: "text", text }] }
      : { content: [{ type: "text", text: text || `HTTP ${res.status}` }], isError: true };
  } catch (e) {
    return { content: [{ type: "text", text: `${method} ${tool.path}: ${e.cause?.message ?? e.message}` }], isError: true };
  }
}

async function handle(msg) {
  const { id, method, params } = msg;
  const reply = id !== undefined && id !== null; // a notification gets no reply
  switch (method) {
    case "initialize":
      return reply && send({ id, result: {
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "selo-ops", version: "1.0.0" },
      } });
    case "ping":
      return reply && send({ id, result: {} });
    case "tools/list":
      return reply && send({ id, result: { tools: await listTools() } });
    case "tools/call": {
      if (!catalogue) await listTools(); // a call before any list: fetch the catalogue once
      const tool = catalogue.get(params?.name);
      if (!tool) return reply && send({ id, error: { code: -32602, message: `Unknown tool: ${params?.name}` } });
      return reply && send({ id, result: await callTool(tool, params?.arguments) });
    }
    default:
      return reply && send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: "Parse error" } });
  }
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return send({ id: null, error: { code: -32600, message: "Invalid Request" } });
  }
  handle(msg).catch((e) => {
    log(e.stack || e.message);
    if (msg.id != null) send({ id: msg.id, error: { code: -32603, message: e.message } });
  });
});

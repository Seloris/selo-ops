#!/usr/bin/env node
// The selo-ops MCP server: a stdio proxy (JSON-RPC 2.0, one message per line) to Selo Ops' agent tools.
// It knows no tool: tools/list relays GET {base}/v1/agent-tools, tools/call sends the entry's method to {base}{path}.
// Base URL: SELO_OPS_URL (default http://127.0.0.1:3900, never PORT). Every request carries X-Selo-Session-Id
// from CLAUDE_CODE_SESSION_ID when it is set. It outlives a restart of Selo Ops (request, askAgain). Logs go to stderr only: stdout is the protocol.
import { createInterface } from "node:readline";
import { setTimeout as pause } from "node:timers/promises";

const base = (process.env.SELO_OPS_URL || "http://127.0.0.1:3900").replace(/\/+$/, "");
const session = process.env.CLAUDE_CODE_SESSION_ID;
const RETRY_MS = Number(process.env.SELO_OPS_RETRY_MS) || 30_000; // a restart of Selo Ops; shorter in the tests
const RETRY_EVERY_MS = 500;
const CALL_MS = Number(process.env.SELO_OPS_CALL_MS) || 120_000; // shorter in the tests
const CUT = new Set(["ECONNRESET", "UND_ERR_SOCKET", "EPIPE"]); // a connection that ended before the answer
let catalogue = null; // name -> {name, description, inputSchema, method, path, isAlwaysLoaded}, the last one read
let isAskingAgain = false;

const log = (msg) => process.stderr.write(`selo-ops-mcp: ${msg}\n`);
const send = (msg) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");

function headers(extra) {
  return session ? { "X-Selo-Session-Id": session, ...extra } : extra;
}

// One request, asked again for `retryMs` while Selo Ops restarts: refused, or its port bound with no app behind it yet (503
// with Retry-After, shared/listen.ts); cut on the way, a GET alone, since Selo Ops may have received a POST. A connection
// per request: on one kept open, a restart would read as a cut.
async function request(url, init, timeoutMs, retryMs = RETRY_MS) {
  const until = Date.now() + retryMs;
  for (;; await pause(RETRY_EVERY_MS)) {
    const isLast = Date.now() >= until;
    try {
      const res = await fetch(url, { ...init, headers: headers({ ...init.headers, Connection: "close" }), signal: AbortSignal.timeout(timeoutMs) });
      const text = await res.text();
      if (isLast || res.status !== 503 || !res.headers.has("retry-after")) return { ok: res.ok, status: res.status, text };
    } catch (e) {
      const code = e.cause?.code;
      if (isLast || !(code === "ECONNREFUSED" || (init.method === "GET" && CUT.has(code)))) throw e;
    }
  }
}

// Reads the catalogue; false when it could not, the last one read then kept.
async function readCatalogue(retryMs) {
  try {
    const res = await request(`${base}/v1/agent-tools`, { method: "GET" }, 30_000, retryMs); // Selo Ops may hold it up to 10 s while a launch settles
    if (!res.ok) throw new Error(`GET /v1/agent-tools: HTTP ${res.status}`);
    const body = JSON.parse(res.text);
    catalogue = new Map((Array.isArray(body?.tools) ? body.tools : []).filter((t) => t?.name && t.path).map((t) => [t.name, t]));
    return true;
  } catch (e) {
    log(`no tool listed: ${e.cause?.message || e.message}`);
    return false;
  }
}

// After a failed listing: asked again until Selo Ops answers, every second at first, then every 30 s; Claude Code lists the
// tools again on the notification. Its timers never keep the proxy alive once the session is gone.
async function askAgain() {
  if (isAskingAgain) return;
  isAskingAgain = true;
  const start = Date.now();
  do await pause(Date.now() - start < RETRY_MS ? 1_000 : 30_000, undefined, { ref: false });
  while (!(await readCatalogue(0)));
  isAskingAgain = false;
  if (catalogue.size) send({ method: "notifications/tools/list_changed" });
}

// Never waits for a Selo Ops that is away: a session's start would wait with it.
async function listTools() {
  if (!(await readCatalogue(0))) void askAgain();
  return [...(catalogue?.values() ?? [])].map(({ name, description, inputSchema, isAlwaysLoaded }) => ({
    name,
    description: description ?? "",
    inputSchema: inputSchema ?? { type: "object" },
    ...(isAlwaysLoaded ? { _meta: { "anthropic/alwaysLoad": true } } : {}),
  }));
}

async function callTool(tool, args = {}) {
  const method = (tool.method || "POST").toUpperCase();
  let url = `${base}${tool.path}`;
  const init = { method };
  if (method === "GET") {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(args ?? {})) {
      if (v != null) q.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
    }
    if (q.size) url += (url.includes("?") ? "&" : "?") + q;
  } else {
    init.headers = { "Content-Type": "application/json; charset=utf-8" };
    init.body = JSON.stringify(args ?? {});
  }
  try {
    const { ok, status, text } = await request(url, init, CALL_MS);
    return ok
      ? { content: [{ type: "text", text }] }
      : { content: [{ type: "text", text: text || `HTTP ${status}` }], isError: true };
  } catch (e) {
    const doubt = method !== "GET" && (CUT.has(e.cause?.code) || e.name === "TimeoutError") ? ". Selo Ops may have received this call without answering: it may have been done, check before calling again" : "";
    return { content: [{ type: "text", text: `${method} ${tool.path}: ${e.cause?.message || e.message}${doubt}` }], isError: true };
  }
}

async function handle(msg) {
  const { id, method, params } = msg;
  const reply = id !== undefined && id !== null; // a notification gets no reply
  switch (method) {
    case "initialize":
      return reply && send({ id, result: {
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "selo-ops", version: "1.0.0" },
      } });
    case "ping":
      return reply && send({ id, result: {} });
    case "tools/list":
      return reply && send({ id, result: { tools: await listTools() } });
    case "tools/call": {
      if (!catalogue) await readCatalogue(); // a call before any list
      const tool = catalogue?.get(params?.name);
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

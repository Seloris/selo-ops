import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "selo-ops-mcp.mjs");

// a fake Selo Ops: the catalogue, a GET tool, a POST tool, a failing tool; every request recorded
const seen = [];
const catalogue = {
  tools: [
    { name: "list_projects", description: "Projects", inputSchema: { type: "object", properties: { q: { type: "string" } } }, method: "GET", path: "/v1/agent-tools/list_projects" },
    { name: "launch_child", description: "Launch", inputSchema: { type: "object" }, method: "POST", path: "/v1/agent-tools/launch_child" },
    { name: "refused", description: "Refused", inputSchema: { type: "object" }, method: "POST", path: "/v1/agent-tools/refused" },
  ],
};
const server = createServer((req, res) => {
  let body = "";
  req.setEncoding("utf8");
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    seen.push({ method: req.method, url: req.url, headers: req.headers, body });
    const url = new URL(req.url, "http://x");
    // a base under /missing has no catalogue (404), one under /garbled answers it with bad JSON
    if (url.pathname === "/missing/v1/agent-tools") return res.writeHead(404).end();
    if (url.pathname === "/garbled/v1/agent-tools") return res.writeHead(200, { "Content-Type": "application/json" }).end("{not json");
    if (url.pathname === "/v1/agent-tools") return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(catalogue));
    if (url.pathname.endsWith("/list_projects")) {
      const reply = () => res.writeHead(200).end(JSON.stringify({ q: url.searchParams.get("q"), n: url.searchParams.get("n") }));
      return url.searchParams.get("q") === "slow" ? setTimeout(reply, 300) : reply();
    }
    if (url.pathname.endsWith("/launch_child")) return res.writeHead(201).end(body);
    res.writeHead(403, { "Content-Type": "application/problem+json" }).end('{"title":"refused"}');
  });
});
let base;
before(() => new Promise((ok) => server.listen(0, "127.0.0.1", () => { base = `http://127.0.0.1:${server.address().port}`; ok(); })));
after(() => server.close());

// spawns the proxy; rpc() sends a request and resolves with its reply, notify() sends without an id,
// raw() writes bytes as they are and resolves with the next reply of id null
function proxy(env) {
  const child = spawn(process.execPath, [script], { env: { ...process.env, CLAUDE_CODE_SESSION_ID: "", ...env } });
  const waiting = new Map();
  let next = 1;
  createInterface({ input: child.stdout }).on("line", (l) => {
    const msg = JSON.parse(l);
    waiting.get(msg.id)?.(msg);
  });
  const request = (method, params) => { const id = next++; return [id, JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"]; };
  return {
    child,
    request,
    expect: (id) => new Promise((ok) => waiting.set(id, ok)),
    raw: (bytes) => new Promise((ok) => { waiting.set(null, ok); child.stdin.write(bytes); }),
    rpc: (method, params) => new Promise((ok) => { const [id, line] = request(method, params); waiting.set(id, ok); child.stdin.write(line); }),
    notify: (method) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"),
    close: () => child.stdin.end(),
  };
}

test("initialize echoes the protocol version with the tools capability; ping; unknown method -32601", async () => {
  const p = proxy({ SELO_OPS_URL: base });
  const init = await p.rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {} });
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.deepEqual(init.result.capabilities, { tools: {} });
  p.notify("notifications/initialized");
  assert.deepEqual((await p.rpc("ping")).result, {});
  assert.equal((await p.rpc("nope")).error.code, -32601);
  p.close();
});

test("tools/list relays the catalogue with the session header; GET as query, POST as JSON body, non-2xx isError", async () => {
  seen.length = 0;
  const p = proxy({ SELO_OPS_URL: `${base}/`, CLAUDE_CODE_SESSION_ID: "sess-1" });
  const list = await p.rpc("tools/list");
  assert.deepEqual(list.result.tools[0], { name: "list_projects", description: "Projects", inputSchema: catalogue.tools[0].inputSchema });
  assert.equal(list.result.tools.length, 3);
  assert.equal(seen[0].url, "/v1/agent-tools");
  assert.equal(seen[0].headers["x-selo-session-id"], "sess-1");

  const get = await p.rpc("tools/call", { name: "list_projects", arguments: { q: "é a", n: 2 } });
  assert.deepEqual(JSON.parse(get.result.content[0].text), { q: "é a", n: "2" });
  assert.equal(get.result.isError, undefined);
  assert.equal(seen[1].method, "GET");
  assert.equal(seen[1].body, "");
  assert.equal(seen[1].headers["x-selo-session-id"], "sess-1");

  const post = await p.rpc("tools/call", { name: "launch_child", arguments: { projectId: "p1", prompt: "café" } });
  assert.deepEqual(JSON.parse(post.result.content[0].text), { projectId: "p1", prompt: "café" });
  assert.equal(seen[2].method, "POST");
  assert.match(seen[2].headers["content-type"], /^application\/json/);

  const refused = await p.rpc("tools/call", { name: "refused", arguments: {} });
  assert.equal(refused.result.isError, true);
  assert.equal(refused.result.content[0].text, '{"title":"refused"}');

  assert.equal((await p.rpc("tools/call", { name: "ghost", arguments: {} })).error.code, -32602);
  p.close();
});

test("no session id: no header", async () => {
  seen.length = 0;
  const p = proxy({ SELO_OPS_URL: base });
  await p.rpc("tools/list");
  assert.equal(seen[0].headers["x-selo-session-id"], undefined);
  p.close();
});

test("Selo Ops unreachable: an empty list, a call to an unknown tool -32602", async () => {
  const p = proxy({ SELO_OPS_URL: "http://127.0.0.1:9" });
  assert.deepEqual((await p.rpc("tools/list")).result.tools, []);
  assert.equal((await p.rpc("tools/call", { name: "list_projects" })).error.code, -32602);
  p.close();
});

test("catalogue 404 or bad JSON: an empty list", async () => {
  for (const prefix of ["/missing", "/garbled"]) {
    const p = proxy({ SELO_OPS_URL: base + prefix });
    assert.deepEqual((await p.rpc("tools/list")).result.tools, [], prefix);
    p.close();
  }
});

test("an entry without a path is not listed", async () => {
  const odd = createServer((req, res) => res.writeHead(200).end(JSON.stringify({ tools: [{ name: "pathless", method: "GET" }, catalogue.tools[0]] })));
  await new Promise((ok) => odd.listen(0, "127.0.0.1", ok));
  const p = proxy({ SELO_OPS_URL: `http://127.0.0.1:${odd.address().port}` });
  assert.deepEqual((await p.rpc("tools/list")).result.tools.map((t) => t.name), ["list_projects"]);
  p.close();
  odd.close();
});

test("a call whose server went away: isError with the network error", async () => {
  const gone = createServer((req, res) => res.writeHead(200).end(JSON.stringify(catalogue)));
  await new Promise((ok) => gone.listen(0, "127.0.0.1", ok));
  const p = proxy({ SELO_OPS_URL: `http://127.0.0.1:${gone.address().port}` });
  assert.equal((await p.rpc("tools/list")).result.tools.length, 3);
  gone.closeAllConnections();
  await new Promise((ok) => gone.close(ok));
  const r = await p.rpc("tools/call", { name: "launch_child", arguments: {} });
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /^POST \/v1\/agent-tools\/launch_child: \S/);
  assert.doesNotMatch(r.result.content[0].text, /fetch failed/);
  p.close();
});

test("a malformed line gets -32700, a non-object line -32600, and the proxy still answers", async () => {
  const p = proxy({ SELO_OPS_URL: base });
  assert.equal((await p.raw("{oops\n")).error.code, -32700);
  for (const line of ["null\n", "1\n", '"x"\n', "[]\n"]) assert.equal((await p.raw(line)).error.code, -32600, line);
  assert.deepEqual((await p.rpc("ping")).result, {});
  p.close();
});

test("a message and a UTF-8 character split across two writes", async () => {
  const p = proxy({ SELO_OPS_URL: base });
  await p.rpc("tools/list");
  const [id, line] = p.request("tools/call", { name: "launch_child", arguments: { prompt: "é" } });
  const bytes = Buffer.from(line);
  const cut = bytes.indexOf(Buffer.from("é")) + 1; // inside the two bytes of é
  const reply = p.expect(id);
  p.child.stdin.write(bytes.subarray(0, cut));
  await new Promise((ok) => setTimeout(ok, 50));
  p.child.stdin.write(bytes.subarray(cut));
  assert.deepEqual(JSON.parse((await reply).result.content[0].text), { prompt: "é" });
  p.close();
});

test("two calls in flight, answered out of order, matched by id", async () => {
  const p = proxy({ SELO_OPS_URL: base });
  await p.rpc("tools/list");
  const [slow, fast] = await Promise.all([
    p.rpc("tools/call", { name: "list_projects", arguments: { q: "slow" } }),
    p.rpc("tools/call", { name: "list_projects", arguments: { q: "fast" } }),
  ]);
  assert.equal(JSON.parse(slow.result.content[0].text).q, "slow");
  assert.equal(JSON.parse(fast.result.content[0].text).q, "fast");
  p.close();
});

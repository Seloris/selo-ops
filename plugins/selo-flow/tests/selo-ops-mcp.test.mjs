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
  const notes = []; // the notifications received, by method
  let next = 1;
  createInterface({ input: child.stdout }).on("line", (l) => {
    const msg = JSON.parse(l);
    if (msg.method) return notes.push(msg.method);
    waiting.get(msg.id)?.(msg);
  });
  const request = (method, params) => { const id = next++; return [id, JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"]; };
  return {
    child,
    notes,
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
  assert.deepEqual(init.result.capabilities, { tools: { listChanged: true } });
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
  const p = proxy({ SELO_OPS_URL: "http://127.0.0.1:9", SELO_OPS_RETRY_MS: "50" });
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
  const p = proxy({ SELO_OPS_URL: `http://127.0.0.1:${gone.address().port}`, SELO_OPS_RETRY_MS: "50" });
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

// a Selo Ops that restarts: start() listens (again) on the same port, stop() refuses every connection, as a killed process does
function restarting(answer = (req, res) => res.writeHead(200).end(JSON.stringify(req.url === "/v1/agent-tools" ? catalogue : { isDone: true }))) {
  const got = [];
  let port = 0;
  let live;
  const start = async () => {
    live = createServer((req, res) => {
      got.push(`${req.method} ${req.url.split("/").pop()}`);
      req.resume().on("end", () => answer(req, res, got));
    });
    await new Promise((ok) => live.listen(port, "127.0.0.1", ok));
    port = live.address().port;
  };
  const stop = async () => {
    const closed = new Promise((ok) => live.close(ok));
    live.closeAllConnections();
    await closed;
  };
  return { got, start, stop, url: () => `http://127.0.0.1:${port}` };
}
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function until(what, ms = 10_000) {
  for (const end = Date.now() + ms; !what(); await wait(20)) assert.ok(Date.now() < end, "waited too long");
}
const LIST_CHANGED = "notifications/tools/list_changed";

test("Selo Ops starts after its session: an empty list at once, then list_changed once and the tools", async () => {
  const ops = restarting();
  await ops.start();
  await ops.stop();
  const p = proxy({ SELO_OPS_URL: ops.url() });
  const asked = Date.now();
  assert.deepEqual((await p.rpc("tools/list")).result.tools, []);
  assert.deepEqual((await p.rpc("tools/list")).result.tools, []);
  assert.ok(Date.now() - asked < 5_000, "the session's start does not wait for Selo Ops");
  await ops.start();
  await until(() => p.notes.length > 0);
  assert.equal((await p.rpc("tools/list")).result.tools.length, 3);
  await wait(1_200);
  assert.deepEqual(p.notes, [LIST_CHANGED]);
  p.close();
  await ops.stop();
});

test("Selo Ops back with no tool for this session: no list_changed", async () => {
  const ops = restarting((req, res) => res.writeHead(200).end('{"tools":[]}'));
  await ops.start();
  await ops.stop();
  const p = proxy({ SELO_OPS_URL: ops.url() });
  await p.rpc("tools/list");
  await ops.start();
  await until(() => ops.got.length > 0);
  await wait(1_200);
  assert.deepEqual(p.notes, []);
  assert.equal(ops.got.length, 1);
  p.close();
  await ops.stop();
});

test("a session that ends while Selo Ops is away: the proxy ends with it", async () => {
  const p = proxy({ SELO_OPS_URL: "http://127.0.0.1:9" });
  await p.rpc("tools/list");
  const exited = new Promise((ok) => p.child.on("exit", ok));
  p.close();
  assert.equal(await Promise.race([exited, wait(5_000).then(() => "still running")]), 0);
  p.child.kill();
});

test("Selo Ops restarts between two calls: both wait for it, a POST received once; its tools still listed meanwhile", async () => {
  const ops = restarting();
  await ops.start();
  const p = proxy({ SELO_OPS_URL: ops.url() });
  await p.rpc("tools/list");
  await p.rpc("tools/call", { name: "launch_child", arguments: {} });
  await ops.stop();
  ops.got.length = 0;
  const calls = Promise.all(["list_projects", "launch_child"].map((name) => p.rpc("tools/call", { name, arguments: {} })));
  assert.equal((await p.rpc("tools/list")).result.tools.length, 3);
  await wait(700);
  await ops.start();
  for (const r of await calls) assert.deepEqual(r.result, { content: [{ type: "text", text: '{"isDone":true}' }] });
  assert.equal(ops.got.filter((g) => g === "POST launch_child").length, 1);
  p.close();
  await ops.stop();
});

test("a call before any list waits for Selo Ops too", async () => {
  const ops = restarting();
  await ops.start();
  await ops.stop();
  const p = proxy({ SELO_OPS_URL: ops.url() });
  const call = p.rpc("tools/call", { name: "launch_child", arguments: {} });
  await wait(700);
  await ops.start();
  assert.equal((await call).result.content[0].text, '{"isDone":true}');
  p.close();
  await ops.stop();
});

test("Selo Ops dies on a call it received: a GET is asked again, a POST never sent twice and said uncertain", async () => {
  const dying = (req, res, got) => {
    if (req.url === "/v1/agent-tools") return res.writeHead(200).end(JSON.stringify(catalogue));
    if (req.method === "POST" || got.filter((g) => g === "GET list_projects").length === 1) return req.socket.destroy();
    res.writeHead(200).end("[]");
  };
  const ops = restarting(dying);
  await ops.start();
  const p = proxy({ SELO_OPS_URL: ops.url() });
  await p.rpc("tools/list");
  assert.equal((await p.rpc("tools/call", { name: "list_projects" })).result.content[0].text, "[]");
  const post = await p.rpc("tools/call", { name: "launch_child", arguments: {} });
  assert.equal(post.result.isError, true);
  assert.match(post.result.content[0].text, /may have been done/);
  await wait(1_200);
  assert.deepEqual(ops.got.slice(1), ["GET list_projects", "GET list_projects", "POST launch_child"]);
  p.close();
  await ops.stop();
});

test("a 503 with Retry-After (the API bound, not started yet) is asked again, a tool's own 503 given as it is", async () => {
  const opening = (req, res, got) => {
    if (req.url === "/v1/agent-tools") return res.writeHead(200).end(JSON.stringify(catalogue));
    if (req.url.endsWith("/refused")) return res.writeHead(503).end('{"title":"busy"}');
    if (got.filter((g) => g === "POST launch_child").length === 1) return res.writeHead(503, { "Retry-After": "1" }).end();
    res.writeHead(201).end("{}");
  };
  const ops = restarting(opening);
  await ops.start();
  const p = proxy({ SELO_OPS_URL: ops.url() });
  await p.rpc("tools/list");
  assert.deepEqual((await p.rpc("tools/call", { name: "launch_child" })).result, { content: [{ type: "text", text: "{}" }] });
  const own = await p.rpc("tools/call", { name: "refused" });
  assert.deepEqual([own.result.isError, own.result.content[0].text], [true, '{"title":"busy"}']);
  assert.equal(ops.got.filter((g) => g === "POST refused").length, 1);
  p.close();
  await ops.stop();
});

test("a tool the catalogue marks loads with its session, the others stay deferred", async () => {
  const marked = { tools: [{ ...catalogue.tools[0], isAlwaysLoaded: true }, { ...catalogue.tools[1], isAlwaysLoaded: false }] };
  const ops = restarting((req, res) => res.writeHead(200).end(JSON.stringify(marked)));
  await ops.start();
  const p = proxy({ SELO_OPS_URL: ops.url() });
  const { tools } = (await p.rpc("tools/list")).result;
  assert.deepEqual(tools.map((t) => t._meta), [{ "anthropic/alwaysLoad": true }, undefined]);
  p.close();
  await ops.stop();
});

test("Selo Ops too long to answer: a POST is said uncertain, a GET is not", async () => {
  const mute = (req, res) => (req.url === "/v1/agent-tools" ? res.writeHead(200).end(JSON.stringify(catalogue)) : undefined);
  const ops = restarting(mute);
  await ops.start();
  const p = proxy({ SELO_OPS_URL: ops.url(), SELO_OPS_CALL_MS: "500" });
  await p.rpc("tools/list");
  const text = async (name) => (await p.rpc("tools/call", { name, arguments: {} })).result.content[0].text;
  assert.match(await text("launch_child"), /may have been done/);
  assert.doesNotMatch(await text("list_projects"), /may have been done/);
  assert.equal(ops.got.filter((g) => g === "POST launch_child").length, 1);
  p.close();
  await ops.stop();
});

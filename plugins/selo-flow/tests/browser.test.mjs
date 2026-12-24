import "./long-temp.mjs";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserPath, isLocal, parse } from "../scripts/browser.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "browser.mjs");
// Its own temp folder: the profiles counted below are this file's alone. Its own folder to run from: so is its browser.
const temp = mkdtempSync(join(tmpdir(), "browser-"));
const profiles = () => (existsSync(join(temp, "selo-browser")) ? readdirSync(join(temp, "selo-browser")).filter((name) => name.startsWith("profile-")) : []);
const skip = browserPath() ? false : "neither Edge nor Chrome here";

const PAGE = `<!doctype html><html lang="en"><title>Local page</title>
<style>:root{color-scheme:light dark}body{margin:0;font:16px/24px sans-serif;background:light-dark(#fff,#000)}#wide{width:900px}#cover{position:fixed;inset:auto 0 0 0;height:60px;background:#ccc}#under{position:fixed;bottom:10px;left:10px}</style>
<h1>Todos</h1><p id="wide">A wide line</p>
<label for="title">Title</label><input id="title"><label>Kind <select id="kind"><option value="a">First</option><option value="b">Second one</option></select></label>
<label>Due <input type="date" id="due"></label><input type="password" aria-label="Secret">
<button id="add" style="width:120px;height:32px">Add</button><button disabled>Locked</button>
<ul id="list"><li><button>Delete</button></li><li><button>Delete</button></li></ul>
<button aria-label="Later" id="later">…</button><button id="ask">Ask</button><button id="break">Break</button><a href="/second" target="_blank">New tab</a>
<button id="under">Under</button><div id="cover">Banner</div>
<script>
const say = (text) => list.insertAdjacentHTML("beforeend", "<li>" + text + "</li>");
add.onclick = () => say("added " + title.value);
title.onkeydown = (e) => { if (e.key === "Enter") say("entered " + title.value); };
kind.onchange = () => say("kind " + kind.value);
due.onchange = () => say("due " + due.value);
[...list.querySelectorAll("button")].forEach((b, i) => (b.onclick = () => say("deleted " + (i + 1))));
later.onclick = () => setTimeout(() => say("came late"), 800);
ask.onclick = () => say("answer " + confirm("Sure?"));
document.getElementById("break").onclick = () => { console.error("said wrong", 42); null.x; };
</script>`;

let url;
let hits;
const server = createServer((request, response) => {
  hits.push(request.url);
  if (request.url === "/away") return response.writeHead(302, { location: "http://192.0.2.1/" }).end();
  response.setHeader("content-type", "text/html; charset=utf-8");
  if (request.url === "/outside") return response.end('<h1>Outside</h1><img src="http://192.0.2.1/a.png">');
  if (request.url === "/slow") return response.end("<title>Slow</title><script>setTimeout(() => (document.body.textContent = 'drawn'), 1200)</script>");
  response.end(request.url === "/second" ? "<title>Second</title><h1>Second page</h1>" : PAGE);
});

// Asynchronous: the page's server is this very process.
const run = (args, cwd = temp, session = "") =>
  new Promise((done) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, CLAUDE_CODE_SESSION_ID: session } });
    let said = "";
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (d) => (said += d));
    child.on("close", (code) => done({ code, said: said.trimEnd() }));
  });
const ok = async (...args) => {
  const { code, said } = await run(args);
  assert.equal(code, 0, said);
  return said;
};
const fails = async (...args) => {
  const { code, said } = await run(args);
  assert.equal(code, 1, said);
  return said;
};

// The processes whose command line names this file's temp folder: the keeper's and every one of the browser's.
const processes = () => {
  const list =
    process.platform === "win32"
      ? spawnSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }"], { encoding: "utf8", maxBuffer: 1 << 26 })
      : spawnSync("ps", ["-axww", "-o", "pid=,args="], { encoding: "utf8", maxBuffer: 1 << 26 });
  assert.equal(list.status, 0, list.stderr);
  return list.stdout.split(/\r?\n/).filter((line) => line.includes(`user-data-dir=${temp}`));
};
const until = async (isTrue, what) => {
  for (let i = 0; i < 60; i++) {
    if (await isTrue()) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  assert.fail(what);
};

before(async () => {
  hits = [];
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${server.address().port}/`;
});
after(async () => {
  await run(["close"]);
  server.closeAllConnections();
  server.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test("only this machine's addresses open", () => {
  for (const url of ["http://localhost:5173/", "http://127.0.0.1:3000/a?b", "http://[::1]:3000/", "https://localhost/"]) assert.ok(isLocal(url), url);
  for (const url of ["http://example.com", "http://192.0.2.1/", "http://localhost.example.com/", "http://127.0.0.1@example.com/", "http://0.0.0.0/", "file:///C:/a.html", "chrome://settings", "data:text/html,a", "localhost:5173", ""]) assert.ok(!isLocal(url), url);
});

test("a call is read whole before anything runs", () => {
  assert.deepEqual(parse(["open", "http://localhost:1/", "--width", "400", "then", "click", "Add", "2"]), { steps: [["open", "http://localhost:1/"], ["click", "Add", "2"]], options: { name: "", idle: 600, width: "400" } });
  assert.equal(parse(["text", "--name", "b"]).options.name, "b");
  const wrong = [["jump"], ["text", "then"], ["click"], ["type", "Title"], ["click", "New", "due", "date"], ["open", "http://example.com/"], ["width", "20"], ["theme", "blue"], ["open", "http://localhost/", "--width", "x"], ["open", "http://localhost/", "--theme"], ["open", "http://localhost/", "--idle", "0"], ["shot", "../a"], ["close", "then", "text"]];
  for (const args of wrong) assert.throws(() => parse(args), undefined, args.join(" "));
});

test("without a browser open: `open` asked for, `close` a no-op, a wrong call exits 2", async () => {
  assert.match(await fails("text"), /no browser is open from this folder: open \{url\}/);
  assert.equal(await ok("close"), "no browser is open");
  assert.equal((await run(["open", "http://example.com/"])).code, 2);
  assert.deepEqual(profiles(), []);
});

test("a page opened, clicked, typed in, read and measured", { skip }, async () => {
  assert.equal(await ok("open", url), `Local page · ${url} · 1440 px · light`);
  assert.match(await ok("text"), /^Todos\n/);
  assert.equal(await ok("type", "Title", "milk & bread", "then", "press", "Enter", "then", "click", "Add"), 'typed in input text « Title » = "milk & bread"\npressed Enter\nclicked button « Add »');
  assert.match(await ok("text", "css=#list"), /entered milk & bread\nadded milk & bread$/);
  // Typing replaces; an empty text clears; a password is never printed.
  assert.match(await ok("type", "title", "tea"), /= "tea"$/);
  assert.equal(await ok("type", "Title", ""), "typed in input text « Title »");
  assert.equal(await ok("type", "Secret", "hush"), "typed in input password « Secret »");
  assert.match(await ok("type", "Kind", "Second one", "then", "type", "Due", "2026-12-23", "then", "text", "css=#list"), /kind b\ndue 2026-12-23$/);
  assert.match(await fails("type", "Kind", "Third"), /no option « Third »: First, Second one/);
  const controls = await ok("controls");
  assert.match(controls, /button « Locked » disabled/);
  assert.match(controls, /button « Later »/);
  assert.ok(!controls.includes("hush"), controls);
  assert.match(await ok("measure", "Add"), /^button « Add » · 120×32 at \d+,\d+ · font /);
  assert.equal(await ok("js", "Promise.resolve({ n: document.querySelectorAll('h1').length })"), '{"n":1}');
});

test("what a click cannot do is said, and stops the call", { skip }, async () => {
  const said = await fails("click", "Delete", "then", "text");
  assert.match(said, /2 match « Delete », add its number:\n {2}1\. button « Delete »/);
  assert.ok(!said.includes("Todos"), said);
  assert.match(await ok("click", "Delete", "2", "then", "text", "css=#list"), /deleted 2/);
  assert.match(await fails("click", "Delete", "3"), /only 2 match/);
  assert.match(await fails("click", "Locked"), /is disabled/);
  assert.match(await fails("click", "Under"), /« Under » is covered by div « Banner »/);
  assert.match(await fails("click", "Nowhere"), /« Nowhere » is not on the page/);
  assert.match(await fails("press", "Enterr"), /unknown key Enterr/);
});

test("what comes late is waited for, a dialog is answered and said", { skip }, async () => {
  assert.match(await ok("open", `${url}slow`, "then", "text"), /\ndrawn$/);
  await ok("open", url);
  assert.match(await ok("click", "Later", "then", "wait", "came late"), /« came late » shows$/);
  assert.match(await ok("click", "Ask", "then", "text", "css=#list"), /confirm « Sure\? » accepted\n[\s\S]*answer true/);
});

test("the console's errors are counted at each call, then given once", { skip }, async () => {
  await ok("errors");
  assert.match(await ok("click", "Break"), /\(2 console errors: errors\)$/);
  assert.match(await ok("errors"), /^said wrong 42\nuncaught: TypeError/);
  assert.equal(await ok("errors"), "no console error");
});

test("the width and the theme are the page's own, a screenshot has them", { skip }, async () => {
  assert.match(await ok("width", "400", "then", "measure"), /window 400×900 · page 900×[\s\S]*1 past the right edge:\np « A wide line »/);
  assert.equal(await ok("theme", "dark", "then", "js", "matchMedia('(prefers-color-scheme: dark)').matches"), "dark\ntrue");
  const file = await ok("shot", "narrow");
  const png = readFileSync(file);
  assert.equal(png.toString("latin1", 1, 4), "PNG");
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [400, 900]);
  // Both are kept by the next page.
  assert.match(await ok("open", url), /400 px · dark$/);
  assert.match(await ok("open", url, "--width", "1440", "--theme", "light"), /1440 px · light$/);
});

test("a link to a new tab is followed", { skip }, async () => {
  await ok("click", "New tab");
  assert.match(await ok("wait", "Second page", "then", "text"), /Second page$/);
});

test("nothing outside this machine is reached, by a redirect nor by an image", { skip }, async () => {
  assert.match(await fails("open", `${url}away`), /did not load: net::ERR_NAME_NOT_RESOLVED \(it leads outside this machine\)/);
  await ok("open", `${url}outside`);
  assert.match(await ok("errors"), /not loaded, outside this machine: http:\/\/192\.0\.2\.1\/a\.png/);
  await ok("js", "void (location.href = 'http://192.0.2.1/')");
  assert.match(await ok("text"), /ERR_NAME_NOT_RESOLVED/);
});

test("`close` leaves no process and no profile", { skip }, async () => {
  assert.equal(profiles().length, 1);
  assert.ok(processes().length > 0);
  assert.equal(await ok("close"), "closed");
  assert.deepEqual(processes(), []);
  assert.deepEqual(profiles(), []);
});

test("a second browser under its own name", { skip }, async () => {
  await ok("open", url, "then", "type", "Title", "first");
  await ok("open", url, "--name", "b");
  assert.equal(await ok("js", "title.value"), '"first"');
  assert.equal(await ok("js", "title.value", "--name", "b"), '""');
  assert.equal(await ok("close", "--name", "b"), "closed");
  assert.equal(await ok("js", "title.value"), '"first"');
  assert.equal(await ok("close"), "closed");
});

test("each session drives a browser of its own, from one folder", { skip }, async () => {
  await ok("open", url);
  assert.deepEqual(await run(["close"], temp, "another-session"), { code: 0, said: "no browser is open" });
  assert.equal(await ok("close"), "closed");
});

test("a keeper killed outright leaves no browser, and the next one deletes its profile", { skip }, async () => {
  await ok("open", url);
  const [left] = profiles();
  process.kill(Number(left.split("-")[1]), "SIGKILL");
  await until(() => processes().length === 0, "the browser outlived its keeper");
  assert.match(await fails("text"), /no browser is open/);
  await ok("open", url);
  await until(() => !profiles().includes(left), "the profile stayed");
  await ok("close");
});

test("a browser that dies, or that nobody uses, takes its keeper and its profile along", { skip }, async () => {
  await ok("open", url);
  const main = processes().find((line) => !line.includes("--type="));
  process.kill(Number.parseInt(main, 10), "SIGKILL");
  await until(() => profiles().length === 0, "the profile stayed");
  assert.match(await fails("text"), /no browser is open/);
  await ok("open", url, "--idle", "1");
  await until(() => profiles().length === 0, "the idle browser stayed");
  assert.deepEqual(processes(), []);
});

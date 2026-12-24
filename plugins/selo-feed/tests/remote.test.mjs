import "./long-temp.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { DENIED, kindOf, masked, outputOf, summaryOf, sweep, wait, waitMsOf, WAIT_MS, HARD_EXIT_MS } from "../scripts/remote.mjs";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "remote.mjs");
const tmp = () => mkdtempSync(join(tmpdir(), "selo-remote-"));
const phone = (dir, on = true) => writeFileSync(join(dir, "remote.json"), JSON.stringify({ schemaVersion: 1, phone: on, at: new Date().toISOString() }));
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const pendings = (dir) => (existsSync(join(dir, "pending")) ? readdirSync(join(dir, "pending")).filter((f) => f.endsWith(".json")) : []);
const answer = (dir, stamp, data) => {
  mkdirSync(join(dir, "answers"), { recursive: true });
  writeFileSync(join(dir, "answers", `${stamp}.json`), typeof data === "string" ? data : JSON.stringify(data));
};
// The test plays Selo Ops: it waits for the hook's pending file, then answers it.
const firstPending = async (dir) => {
  for (let i = 0; i < 200; i++) {
    const [f] = pendings(dir);
    if (f) return json(join(dir, "pending", f));
    await sleep(10);
  }
  throw new Error("no pending file");
};

const QUESTIONS = [
  { question: "Which colour?", header: "Colour", options: [{ label: "Blue", description: "calm" }, { label: "Red" }], multiSelect: false },
  { question: "Which sizes?", header: "Sizes", options: [{ label: "S" }, { label: "M" }], multiSelect: true },
];
const ask = { hook_event_name: "PreToolUse", session_id: "s1", cwd: "C:/p", tool_name: "AskUserQuestion", tool_input: { questions: QUESTIONS } };
const perm = { hook_event_name: "PermissionRequest", session_id: "s1", cwd: "C:/p", tool_name: "Bash", tool_input: { command: "npm publish --token abc123", description: "Publish" }, permission_suggestions: [] };

test("kindOf picks the two waiting events only", () => {
  assert.equal(kindOf(ask), "question");
  assert.equal(kindOf(perm), "permission");
  assert.equal(kindOf({ ...ask, tool_name: "Bash" }), null);
  assert.equal(kindOf({ ...perm, tool_name: "AskUserQuestion" }), null);
  assert.equal(kindOf({ hook_event_name: "Stop" }), null);
});

test("summaryOf gives a readable line, never a content nor a secret", () => {
  assert.deepEqual(summaryOf("Bash", perm.tool_input), { summary: "npm publish --token ***", description: "Publish" });
  assert.equal(masked("GITHUB_TOKEN=ghp_x API_KEY='k' curl -H 'Authorization: Bearer abc.def' u"), "GITHUB_TOKEN=*** API_KEY=*** curl -H 'Authorization: Bearer ***' u");
  assert.equal(masked('git commit -m "fix token refresh"'), 'git commit -m "fix token refresh"');
  assert.deepEqual(summaryOf("Write", { file_path: "C:/p/a.ts", content: "secret body" }), { summary: "C:/p/a.ts", description: null });
  assert.deepEqual(summaryOf("Edit", { file_path: "a.ts", old_string: "x", new_string: "y" }).summary, "a.ts");
  assert.equal(summaryOf("WebFetch", { url: "https://x.test/?api_key=1", prompt: "p" }).summary, "https://x.test/?api_key=***");
  assert.equal(summaryOf("Grep", { pattern: "foo", path: "src" }).summary, "foo in src");
  assert.equal(summaryOf("mcp__db__query", { sql: "select secret", limit: 3 }).summary, "mcp__db__query(sql, limit)");
  assert.equal(summaryOf("Bash", { command: "x".repeat(3000) }).summary.length, 2001);
});

test("outputOf: a question's answer repeats the input, multi-select labels joined", () => {
  const out = outputOf("question", ask.tool_input, { answers: { "Which colour?": "Blue", "Which sizes?": ["S", "M"], "Other?": "x" } });
  assert.deepEqual(out, {
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { questions: QUESTIONS, answers: { "Which colour?": "Blue", "Which sizes?": "S, M" } } },
  });
  assert.equal(outputOf("question", ask.tool_input, { answers: { "Which colour?": "a free text" } }).hookSpecificOutput.updatedInput.answers["Which colour?"], "a free text");
  assert.equal(outputOf("question", ask.tool_input, { answers: {} }), null);
  assert.equal(outputOf("question", ask.tool_input, {}), null);
});

test("outputOf: a permission allows or denies", () => {
  assert.deepEqual(outputOf("permission", {}, { behavior: "allow", message: "ignored" }), { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
  assert.deepEqual(outputOf("permission", {}, { behavior: "deny", message: "not now" }).hookSpecificOutput.decision, { behavior: "deny", message: "not now" });
  assert.equal(outputOf("permission", {}, { behavior: "deny" }).hookSpecificOutput.decision.message, DENIED);
  assert.equal(outputOf("permission", {}, { behavior: "maybe" }), null);
});

test("phone mode off: the wait is written read-only and the hook returns at once", async () => {
  const dir = tmp();
  assert.equal(await wait(ask, { dir, stamp: "a1" }), null);
  const p = json(join(dir, "pending", "a1.json"));
  assert.deepEqual([p.kind, p.sessionId, p.cwd, p.waiting, p.waitUntil, p.stamp], ["question", "s1", "C:/p", false, null, "a1"]);
  assert.deepEqual(p.questions[0], { question: "Which colour?", header: "Colour", options: [{ label: "Blue", description: "calm" }, { label: "Red", description: null }], multiSelect: false });
  assert.equal(p.questions[1].multiSelect, true);
  phone(dir, false);
  assert.equal(await wait(perm, { dir, stamp: "a2" }), null);
  assert.deepEqual(["kind", "toolName", "summary", "description", "waiting"].map((k) => json(join(dir, "pending", "a2.json"))[k]), ["permission", "Bash", "npm publish --token ***", "Publish", false]);
});

test("phone mode on: an answer for another stamp is ignored, its own is handed back, files cleaned", async () => {
  const dir = tmp();
  phone(dir);
  const run = wait(ask, { dir, pollMs: 10, waitMs: 5000 });
  const p = await firstPending(dir);
  assert.equal(p.waiting, true);
  assert.ok(Date.parse(p.waitUntil) > Date.now());
  answer(dir, p.stamp, { stamp: "someone-else", answers: { "Which colour?": "Red" } });
  await sleep(60);
  answer(dir, p.stamp, { stamp: p.stamp, answers: { "Which colour?": "Blue", "Which sizes?": ["M"] } });
  const out = await run;
  assert.deepEqual(out.hookSpecificOutput.updatedInput.answers, { "Which colour?": "Blue", "Which sizes?": "M" });
  assert.deepEqual(pendings(dir), []);
  assert.deepEqual(readdirSync(join(dir, "answers")), []);
});

test("phone mode on: a permission is denied with its message", async () => {
  const dir = tmp();
  phone(dir);
  const run = wait(perm, { dir, pollMs: 10, waitMs: 5000 });
  const p = await firstPending(dir);
  answer(dir, p.stamp, { stamp: p.stamp, behavior: "deny", message: "pas maintenant" });
  assert.deepEqual((await run).hookSpecificOutput.decision, { behavior: "deny", message: "pas maintenant" });
});

test("phone mode on: a release, a question's or a permission's, hands nothing back at once, the wait removed", async () => {
  for (const event of [ask, perm]) {
    const dir = tmp();
    phone(dir);
    const run = wait(event, { dir, pollMs: 10, waitMs: 5000 });
    const p = await firstPending(dir);
    answer(dir, p.stamp, { stamp: p.stamp, release: true });
    const started = Date.now();
    assert.equal(await run, null);
    assert.ok(Date.now() - started < 1000);
    assert.deepEqual(pendings(dir), []);
    assert.deepEqual(readdirSync(join(dir, "answers")), []);
  }
});

test("the deadline, an unreadable answer: nothing handed back, the wait removed", async () => {
  const dir = tmp();
  phone(dir);
  assert.equal(await wait(ask, { dir, pollMs: 10, waitMs: 80, stamp: "t1" }), null);
  assert.deepEqual(pendings(dir), []);
  const run = wait(ask, { dir, pollMs: 10, waitMs: 5000, stamp: "t2" });
  await firstPending(dir);
  answer(dir, "t2", "{ half");
  assert.equal(await run, null);
  assert.deepEqual(pendings(dir), []);
  assert.equal(existsSync(join(dir, "answers", "t2.json")), false);
});

test("phone mode turned off during the wait: the dialog shows, the wait stays read-only", async () => {
  const dir = tmp();
  phone(dir);
  const run = wait(ask, { dir, pollMs: 10, waitMs: 5000, stamp: "o1" });
  await firstPending(dir);
  phone(dir, false);
  assert.equal(await run, null);
  const p = json(join(dir, "pending", "o1.json"));
  assert.deepEqual([p.waiting, p.waitUntil], [false, null]);
});

test("the wait lasts remote.json's waitSeconds; absent, not an integer or out of range: 86370 s", () => {
  const dir = tmp();
  assert.equal(waitMsOf(dir), WAIT_MS);
  const set = (waitSeconds) => writeFileSync(join(dir, "remote.json"), JSON.stringify({ schemaVersion: 1, phone: true, waitSeconds, at: new Date().toISOString() }));
  for (const s of [30, 60, 86370]) {
    set(s);
    assert.equal(waitMsOf(dir), s * 1000);
  }
  for (const s of [29, 86371, 0, -60, 60.5, "60", null, undefined]) {
    set(s);
    assert.equal(waitMsOf(dir), 86_370_000, String(s));
  }
  writeFileSync(join(dir, "remote.json"), "{ half");
  assert.equal(waitMsOf(dir), 86_370_000);
});

test("the waiting hooks' timeout outlasts the wait and the exit; one timer holds the exit", () => {
  const hooks = JSON.parse(readFileSync(join(dirname(script), "..", "hooks", "hooks.json"), "utf8")).hooks;
  const waiting = Object.values(hooks).flat().flatMap((m) => m.hooks).filter((h) => h.command.includes("remote.mjs") && h.statusMessage);
  assert.equal(waiting.length, 2);
  for (const h of waiting) assert.ok(WAIT_MS < HARD_EXIT_MS && HARD_EXIT_MS < h.timeout * 1000, String(h.timeout));
  assert.ok(HARD_EXIT_MS <= 2 ** 31 - 1);
});

test("phone mode on: the pending file's deadline follows waitSeconds", async () => {
  const dir = tmp();
  writeFileSync(join(dir, "remote.json"), JSON.stringify({ schemaVersion: 1, phone: true, waitSeconds: 45, at: new Date().toISOString() }));
  const run = wait(ask, { dir, pollMs: 10 });
  const p = await firstPending(dir);
  const ms = Date.parse(p.waitUntil) - Date.parse(p.at);
  assert.ok(ms > 44_000 && ms <= 45_000, String(ms));
  answer(dir, p.stamp, { stamp: p.stamp, release: true });
  assert.equal(await run, null);
});

test("sweep: the session's waits that are over go, a live wait and other sessions stay", () => {
  const dir = tmp();
  mkdirSync(join(dir, "pending"));
  const put = (stamp, p) => writeFileSync(join(dir, "pending", `${stamp}.json`), JSON.stringify({ stamp, sessionId: "s1", kind: "question", waiting: false, waitUntil: null, ...p }));
  const future = new Date(Date.now() + 60000).toISOString();
  put("q-ro");
  put("p-ro", { kind: "permission" });
  put("p-live", { kind: "permission", waiting: true, waitUntil: future });
  put("p-dead", { kind: "permission", waiting: true, waitUntil: new Date(Date.now() - 1000).toISOString() });
  put("other", { sessionId: "s2" });
  answer(dir, "orphan", { stamp: "orphan" });
  answer(dir, "p-live", { stamp: "p-live", behavior: "allow" });
  sweep({ hook_event_name: "PostToolUse", tool_name: "AskUserQuestion", session_id: "s1" }, { dir });
  assert.deepEqual(pendings(dir).sort(), ["other.json", "p-dead.json", "p-live.json", "p-ro.json"]);
  assert.deepEqual(readdirSync(join(dir, "answers")), ["p-live.json"]);
  sweep({ hook_event_name: "PreToolUse", tool_name: "Bash", session_id: "s1" }, { dir });
  assert.equal(pendings(dir).length, 4);
  sweep({ hook_event_name: "Stop", session_id: "s1" }, { dir });
  assert.deepEqual(pendings(dir).sort(), ["other.json", "p-live.json"]);
  // The session is over: no hook of it waits any more.
  sweep({ hook_event_name: "SessionEnd", session_id: "s1" }, { dir });
  assert.deepEqual(pendings(dir), ["other.json"]);
});

const runHook = (dir, input) =>
  new Promise((done) => {
    const child = spawn(process.execPath, [script], { env: { ...process.env, SELO_OPS_DIR: dir }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out }));
    child.stdin.end(typeof input === "string" ? input : JSON.stringify(input));
  });

test("the hook process prints the answer on stdout, and nothing otherwise", async () => {
  const dir = tmp();
  phone(dir);
  const run = runHook(dir, perm);
  const p = await (async () => {
    for (let i = 0; i < 500; i++) {
      const [f] = pendings(dir);
      if (f) return json(join(dir, "pending", f));
      await sleep(10);
    }
  })();
  answer(dir, p.stamp, { stamp: p.stamp, behavior: "allow" });
  const { code, out } = await run;
  assert.equal(code, 0);
  assert.deepEqual(JSON.parse(out), { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } });
  phone(dir, false);
  assert.deepEqual(await runHook(dir, ask), { code: 0, out: "" });
  assert.deepEqual(await runHook(dir, "not json"), { code: 0, out: "" });
  assert.deepEqual(await runHook(dir, { hook_event_name: "Stop", session_id: "s1" }), { code: 0, out: "" });
});

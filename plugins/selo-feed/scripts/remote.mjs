#!/usr/bin/env node
// Questions and permissions answered from Selo Ops (docs/revamp-2.0.0/ops-export.md §9). A `PreToolUse` on
// `AskUserQuestion` or a `PermissionRequest` writes the wait to `pending/{stamp}.json`. Phone mode off (no
// `remote.json`, or `phone` not true): it returns at once and the dialog shows. Phone mode on: it waits for
// `answers/{stamp}.json`, then hands the answer to Claude Code. At the deadline, on any error, on an unreadable
// answer: nothing is printed and the normal flow goes on. A hook never blocks a session.
// The turn-end hooks and a `PostToolUse` on `AskUserQuestion` sweep the session's waits that are over.
// Usage: node remote.mjs   a hook: its input on stdin; prints the hook's answer or nothing; always exits 0
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Kept here, not in ops.mjs, which re-exports them: a PermissionRequest on every tool call loads this file alone,
// not ops.mjs and its graph (manifest, spec-check, usage…).
export const opsDir = (env = process.env) => env.SELO_OPS_DIR || join(env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "selo");
// Written to a temp file of this process, then renamed: a reader never sees half a file.
export const writeJson = (file, data) => {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  for (let i = 0; i < 3; i++) {
    try {
      return renameSync(tmp, file);
    } catch {
      // Windows: a reader holding the file open makes the rename fail for a moment
    }
  }
  rmSync(tmp, { force: true });
};

export const SCHEMA = 1;
// The waiting hooks' timeout is 86400 s, a day (hooks/hooks.json): the wait ends 30 s before it, and the process exits 10 s
// before the kill. One timer holds HARD_EXIT_MS, far under setTimeout's 2^31-1 ms; the wait itself polls.
export const WAIT_MS = 86_370_000;
const WAIT_MIN_S = 30;
export const HARD_EXIT_MS = 86_390_000;
const POLL_MS = 500;
const CAP = 2000;
export const DENIED = "Denied from Selo Ops.";

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
export const phoneOn = (dir) => readJson(join(dir, "remote.json"))?.phone === true;
// The wait Selo Ops' setting asks (`waitSeconds`, 30 to 86370); absent, not an integer or out of range: 86370 s.
export const waitMsOf = (dir) => {
  const s = readJson(join(dir, "remote.json"))?.waitSeconds;
  return Number.isInteger(s) && s >= WAIT_MIN_S && s * 1000 <= WAIT_MS ? s * 1000 : WAIT_MS;
};

export const kindOf = (e) =>
  e?.hook_event_name === "PreToolUse" && e.tool_name === "AskUserQuestion" ? "question"
  : e?.hook_event_name === "PermissionRequest" && e.tool_name !== "AskUserQuestion" ? "permission"
  : null;

// What looks like a secret in a command or a URL is masked: `TOKEN=…`, `--password …`, `Bearer …`.
const SECRET = "[\\w-]*(?:token|secret|password|passwd|api[_-]?key)[\\w-]*";
export const masked = (text) =>
  text
    .replace(new RegExp(`(\\b${SECRET}\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^\\s"'&]+)`, "gi"), "$1***")
    .replace(new RegExp(`(\\s--?${SECRET}\\s+)("[^"]*"|'[^']*'|[^\\s"'-]\\S*)`, "gi"), "$1***")
    .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]+/g, "$1 ***");

const str = (v) => (typeof v === "string" && v ? v : null);
const cut = (t) => (t.length > CAP ? `${t.slice(0, CAP)}…` : t);

// A permission's readable line: the command, a path, a URL or a pattern; never a file's content, never the input whole.
export function summaryOf(name, input) {
  const i = input && typeof input === "object" ? input : {};
  if (str(i.command)) return { summary: cut(masked(i.command)), description: str(i.description) };
  const path = str(i.file_path) ?? str(i.notebook_path);
  if (path) return { summary: path, description: null };
  if (str(i.url)) return { summary: cut(masked(i.url)), description: null };
  if (str(i.pattern)) return { summary: cut(i.pattern + (str(i.path) ? ` in ${i.path}` : "")), description: null };
  if (str(i.path)) return { summary: i.path, description: null };
  return { summary: `${name}(${Object.keys(i).join(", ")})`, description: null };
}

export const questionsOf = (input) =>
  (Array.isArray(input?.questions) ? input.questions : []).map((q) => ({
    question: String(q?.question ?? ""),
    header: str(q?.header),
    options: (Array.isArray(q?.options) ? q.options : []).map((o) => ({ label: String(o?.label ?? ""), description: str(o?.description) })),
    multiSelect: q?.multiSelect === true,
  }));

export const pendingOf = (e, kind, stamp, waitUntil) => ({
  schemaVersion: SCHEMA,
  stamp,
  kind,
  sessionId: e.session_id,
  agentId: e.agent_id ?? null,
  cwd: e.cwd ?? null,
  at: new Date().toISOString(),
  waiting: waitUntil !== null,
  waitUntil,
  ...(kind === "question" ? { questions: questionsOf(e.tool_input) } : { toolName: e.tool_name, ...summaryOf(e.tool_name, e.tool_input) }),
});

// The hook's output for an answer of Selo Ops, or null when it says nothing usable.
export function outputOf(kind, input, answer) {
  if (kind === "permission") {
    if (answer.behavior === "allow") return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } };
    if (answer.behavior === "deny") return { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: str(answer.message) ?? DENIED } } };
    return null;
  }
  const given = answer.answers && typeof answer.answers === "object" ? answer.answers : {};
  const answers = {};
  for (const { question } of questionsOf(input)) {
    const v = given[question];
    const text = Array.isArray(v) ? v.filter((l) => typeof l === "string" && l).join(", ") : typeof v === "string" ? v : "";
    if (text) answers[question] = text;
  }
  if (!Object.keys(answers).length) return null;
  // updatedInput replaces the whole input: it repeats it, `questions` included.
  return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { ...input, answers } } };
}

// Writes the wait; in phone mode, waits for its answer. Returns the hook's output, or null for the normal flow.
export async function wait(e, { dir = opsDir(), waitMs = waitMsOf(dir), pollMs = POLL_MS, stamp = randomUUID() } = {}) {
  const kind = kindOf(e);
  if (!kind || !e.session_id) return null;
  const pendingFile = join(dir, "pending", `${stamp}.json`);
  const answerFile = join(dir, "answers", `${stamp}.json`);
  const until = Date.now() + waitMs;
  if (!phoneOn(dir)) {
    writeJson(pendingFile, pendingOf(e, kind, stamp, null));
    return null;
  }
  writeJson(pendingFile, pendingOf(e, kind, stamp, new Date(until).toISOString()));
  let keep = false;
  try {
    let unreadable = 0;
    while (Date.now() < until) {
      await sleep(Math.min(pollMs, Math.max(0, until - Date.now())));
      // Phone mode turned off: the dialog shows, the wait stays read-only until the sweep.
      if (!phoneOn(dir)) {
        writeJson(pendingFile, pendingOf(e, kind, stamp, null));
        keep = true;
        return null;
      }
      if (!existsSync(answerFile)) continue;
      const answer = readJson(answerFile);
      // Read twice in a row unreadable: given up (once may be a write landing on Windows).
      if (!answer || typeof answer !== "object") {
        if (++unreadable >= 2) return null;
        continue;
      }
      unreadable = 0;
      if (answer.stamp !== stamp) continue;
      return outputOf(kind, e.tool_input, answer);
    }
    return null;
  } finally {
    if (!keep) rmSync(pendingFile, { force: true });
    rmSync(answerFile, { force: true });
  }
}

const filesIn = (dir) => {
  try {
    return readdirSync(dir).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
};

// The session's waits that are over: read-only ones, and waiting ones past their deadline (a hook killed). A waiting
// one still in time is kept: a background subagent may wait past the main turn's end; at SessionEnd, every one goes.
// Answers with no wait go too.
export function sweep(e, { dir = opsDir(), now = Date.now() } = {}) {
  const ev = e?.hook_event_name;
  const questionsOnly = ev === "PostToolUse" && e.tool_name === "AskUserQuestion";
  if (!e?.session_id || !(questionsOnly || ["UserPromptSubmit", "Stop", "StopFailure", "SessionEnd"].includes(ev))) return;
  const pending = join(dir, "pending");
  for (const f of filesIn(pending)) {
    const p = readJson(join(pending, f));
    if (!p || p.sessionId !== e.session_id || (questionsOnly && p.kind !== "question")) continue;
    if (ev === "SessionEnd" || !p.waiting || !(Date.parse(p.waitUntil) > now)) rmSync(join(pending, f), { force: true });
  }
  const answers = join(dir, "answers");
  for (const f of filesIn(answers)) if (!existsSync(join(pending, f))) rmSync(join(answers, f), { force: true });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  setTimeout(() => process.exit(0), HARD_EXIT_MS).unref();
  try {
    let data = "";
    for await (const chunk of process.stdin) data += chunk;
    const e = JSON.parse(data.replace(/^﻿/, "").trim() || "{}");
    if (kindOf(e)) {
      const out = await wait(e);
      // No process.exit after the write: a pipe write may still be in flight; the process ends once it drains.
      if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
    } else sweep(e);
  } catch {
    // fail silent: the normal flow goes on
  }
}

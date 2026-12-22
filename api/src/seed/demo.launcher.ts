import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { SessionLauncher } from "../features/launches/launches.launcher.js";
import type { FolderOpener } from "../features/bugs/bugs.opener.js";
import type { Transcriber } from "../features/dictation/dictation.transcriber.js";
import type { Pusher } from "../features/push/push.pusher.js";
import type { SessionScreenReader } from "../features/sessions/sessions.screen.js";
import type { SessionStopper } from "../features/sessions/sessions.stopper.js";
import type { UsageReader } from "../features/usage/usage.reader.js";
import type { Clock } from "../shared/clock.js";

// sessions-live FR-104: the demo never calls Claude: its quotas are fixed shares, the 5-hour window resetting in 2 h 15,
// the weekly one in 3 days, from the moment of the read.
export function createDemoUsageReader(clock: Clock): UsageReader {
  return {
    read: () => {
      const now = clock.now().getTime();
      const at = (ms: number) => new Date(now + ms).toISOString();
      return Promise.resolve({ fiveHour: { utilization: 42, resetsAt: at(135 * 60_000) }, sevenDay: { utilization: 60, resetsAt: at(3 * 24 * 3_600_000) } });
    },
  };
}

// The demo never starts nor stops Claude Code: its launcher and its stopper answer a success after a short delay; a
// launch answers a new session id the export never sees, so it shows « Démarrage… » then « Bloquée au démarrage »
// (`session` BR-35); a resume answers the session it resumed, as Claude Code does when it continues it under its own id.
const DEMO_LAUNCH_DELAY_MS = 800;
const DEMO_STOP_DELAY_MS = 800;

// The job ids of the demo's launches, the one it starts and the one it seeds: their screen is a start dialog.
export const DEMO_LAUNCH_JOB_ID = "demo1234";
export const DEMO_STUCK_JOB_ID = "demo9abc";

export function createDemoLauncher(delayMs = DEMO_LAUNCH_DELAY_MS): SessionLauncher {
  return {
    launch: () => new Promise((resolve) => setTimeout(() => resolve({ id: DEMO_LAUNCH_JOB_ID, sessionId: randomUUID() }), delayMs)),
    resume: ({ sessionId }) => new Promise((resolve) => setTimeout(() => resolve({ id: "demo5678", sessionId }), delayMs)),
    // The demo's jobs are never cleared.
    currentSessionOf: () => Promise.resolve(null),
  };
}

// The demo never sends a push: its watch is not started, and a push would succeed without leaving the machine.
export function createDemoPusher(): Pusher {
  return { send: () => Promise.resolve() };
}

// app FR-19: the demo never runs whisper.cpp: a dictation answers a fixed French sentence after a short delay.
const DEMO_TRANSCRIBE_DELAY_MS = 800;
export const DEMO_TRANSCRIPTION = "Ajoute un test pour le cas où la liste est vide.";
export function createDemoTranscriber(): Transcriber {
  return { transcribe: () => new Promise((resolve) => setTimeout(() => resolve(DEMO_TRANSCRIPTION), DEMO_TRANSCRIBE_DELAY_MS)) };
}

// `workbench` FR-06: the demo never opens a window on the machine.
export const demoFolderOpener: FolderOpener = () => Promise.resolve();

// The status file of the stopped job goes, as Claude Code removes it.
export function createDemoStopper(claudeSessionsDir: string, delayMs = DEMO_STOP_DELAY_MS): SessionStopper {
  return {
    stop: async (jobId) => {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      for (const name of readdirSync(claudeSessionsDir)) {
        const path = join(claudeSessionsDir, name);
        if ((JSON.parse(readFileSync(path, "utf8")) as { jobId?: string | null }).jobId === jobId) rmSync(path);
      }
    },
  };
}

// `session` BR-34: the demo never runs `claude logs`: its screen is a frame of Claude Code's terminal, with its colours,
// absolute moves, cursor-forwards and erases, as the log gives them; its timer moves, so each read shows a new frame.
const ESC = "\u001b";
const at = (row: number, column: number) => `${ESC}[${String(row)};${String(column)}H`;
const DEMO_WIDTH = 110;

// `session` BR-35: a launch stuck before its first hook, on the dialog of a project's MCP servers never approved.
const START_DIALOG = [
  `${ESC}[?25l${ESC}]0;claude\u0007`,
  `${at(1, 1)}${ESC}[2m╭${"─".repeat(DEMO_WIDTH - 2)}╮${ESC}[22m`,
  `${at(2, 1)}${ESC}[2m│${ESC}[22m ${ESC}[1mNew MCP server found in .mcp.json: azure-devops${ESC}[22m`,
  `${at(4, 3)}MCP servers may execute code or access system resources. All tool calls require approval.`,
  `${at(6, 3)}${ESC}[38;5;174m❯${ESC}[39m 1. Use this and all future MCP servers in this project`,
  `${at(7, 5)}2. Use this MCP server`,
  `${at(8, 5)}3. Continue without using this MCP server`,
  `${at(10, 1)}${ESC}[2m╰${"─".repeat(DEMO_WIDTH - 2)}╯${ESC}[22m`,
  `${at(11, 3)}${ESC}[2mEnter to confirm · Esc to reject${ESC}[22m\u000d\u000a`,
].join("");

export function createDemoScreenReader(startedAt = Date.now()): SessionScreenReader {
  return {
    read: (jobId) => {
      if (jobId === DEMO_LAUNCH_JOB_ID || jobId === DEMO_STUCK_JOB_ID) return Promise.resolve(START_DIALOG);
      const seconds = 754 + Math.floor((Date.now() - startedAt) / 1000);
      const frame = [
        `${ESC}[?25l${ESC}]0;claude\u0007`,
        `${at(31, 1)}${ESC}[38;5;174m●${ESC}[39m Bash(npx vitest run checkout)${ESC}[${String(DEMO_WIDTH - 33)}X`,
        `${at(32, 3)}⎿  ${ESC}[32m✓${ESC}[39m src/features/checkout/ui/AddressForm.test.ts ${ESC}[2m(9 tests)${ESC}[22m`,
        `${at(33, 6)}${ESC}[32m✓${ESC}[39m src/features/checkout/data/checkoutSchema.test.ts ${ESC}[2m(14 tests)${ESC}[22m`,
        `${at(34, 6)}${ESC}[1mTest Files${ESC}[22m${ESC}[2C${ESC}[32m2 passed${ESC}[39m (2)`,
        `${at(36, 1)}${ESC}[38;5;174m●${ESC}[39m Update(web/src/features/checkout/pages/CheckoutPage.tsx)`,
        `${at(37, 3)}⎿  Updated ${ESC}[1mCheckoutPage.tsx${ESC}[22m with ${ESC}[32m24${ESC}[39m additions and ${ESC}[31m6${ESC}[39m removals`,
        `${at(39, 1)}${ESC}[38;5;174m✻${ESC}[39m ${ESC}[38;5;174mValidating each field live…${ESC}[39m ${ESC}[2m(${String(seconds)}s · ↓ 18.4k tokens · esc to interrupt)${ESC}[22m`,
        `${at(41, 1)}${ESC}[2m╭${"─".repeat(DEMO_WIDTH - 2)}╮${ESC}[22m`,
        `${at(42, 1)}${ESC}[2m│${ESC}[22m >${ESC}[${String(DEMO_WIDTH - 4)}C${ESC}[2m│${ESC}[22m`,
        `${at(43, 1)}${ESC}[2m╰${"─".repeat(DEMO_WIDTH - 2)}╯${ESC}[22m`,
        `${at(44, 3)}${ESC}[2m⏵⏵ auto mode on (shift+tab to cycle)${ESC}[22m\u000d\u000a`,
      ];
      return Promise.resolve(frame.join(""));
    },
  };
}

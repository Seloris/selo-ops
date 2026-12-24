import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { SessionLauncher } from "../features/launches/launches.launcher.js";
import type { FolderOpener } from "../features/bugs/bugs.opener.js";
import type { ClaudeTerminal } from "../features/trust/trust.terminal.js";
import type { Transcriber } from "../features/dictation/dictation.transcriber.js";
import type { Pusher } from "../features/push/push.pusher.js";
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

// The job id of the launch the demo seeds.
export const DEMO_STUCK_JOB_ID = "demo9abc";

export function createDemoLauncher(delayMs = DEMO_LAUNCH_DELAY_MS): SessionLauncher {
  return {
    launch: () => new Promise((resolve) => setTimeout(() => resolve({ id: "demo1234", sessionId: randomUUID() }), delayMs)),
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

// `app` FR-47: nor a terminal.
export const demoTerminal: ClaudeTerminal = { open: () => Promise.resolve(), commandOf: (folder) => `Set-Location -LiteralPath '${folder}'; claude` };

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

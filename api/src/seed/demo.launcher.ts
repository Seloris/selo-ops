import { randomUUID } from "node:crypto";
import type { SessionLauncher } from "../features/launches/launches.launcher.js";
import type { Pusher } from "../features/push/push.pusher.js";
import type { SessionScreenReader } from "../features/sessions/sessions.screen.js";
import type { SessionStopper } from "../features/sessions/sessions.stopper.js";

// The demo never starts nor stops Claude Code: its launcher and its stopper answer a success after a short delay; a
// launch answers a new session id the export never sees, so it shows « Démarrage… » then « Bloquée au démarrage »
// (`session` BR-35); a resume answers the session it resumed, as Claude Code does when it continues it under its own id.
const DEMO_LAUNCH_DELAY_MS = 800;
const DEMO_STOP_DELAY_MS = 800;

export function createDemoLauncher(delayMs = DEMO_LAUNCH_DELAY_MS): SessionLauncher {
  return {
    launch: () => new Promise((resolve) => setTimeout(() => resolve({ id: "demo1234", sessionId: randomUUID() }), delayMs)),
    resume: ({ sessionId }) => new Promise((resolve) => setTimeout(() => resolve({ id: "demo5678", sessionId }), delayMs)),
  };
}

// The demo never sends a push: its watch is not started, and a push would succeed without leaving the machine.
export function createDemoPusher(): Pusher {
  return { send: () => Promise.resolve() };
}

export function createDemoStopper(delayMs = DEMO_STOP_DELAY_MS): SessionStopper {
  return {
    stop: () => new Promise((resolve) => setTimeout(resolve, delayMs)),
  };
}

// `session` BR-34: the demo never runs `claude logs`: its screen is a frame of Claude Code's terminal, with its colours,
// absolute moves, cursor-forwards and erases, as the log gives them; its timer moves, so each read shows a new frame.
const ESC = "\u001b";
const at = (row: number, column: number) => `${ESC}[${String(row)};${String(column)}H`;
const DEMO_WIDTH = 110;

export function createDemoScreenReader(startedAt = Date.now()): SessionScreenReader {
  return {
    read: () => {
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

import type { SessionLauncher } from "../features/launches/launches.launcher.js";
import type { SessionStopper } from "../features/sessions/sessions.stopper.js";

// The demo never starts nor stops Claude Code: its launcher and its stopper answer a success after a short delay.
const DEMO_LAUNCH_DELAY_MS = 800;
const DEMO_STOP_DELAY_MS = 800;

export function createDemoLauncher(delayMs = DEMO_LAUNCH_DELAY_MS): SessionLauncher {
  return {
    launch: () => new Promise((resolve) => setTimeout(() => resolve({ id: "demo1234", sessionId: null }), delayMs)),
  };
}

export function createDemoStopper(delayMs = DEMO_STOP_DELAY_MS): SessionStopper {
  return {
    stop: () => new Promise((resolve) => setTimeout(resolve, delayMs)),
  };
}

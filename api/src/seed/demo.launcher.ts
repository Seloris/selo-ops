import type { SessionLauncher } from "../features/launches/launches.launcher.js";
import type { Pusher } from "../features/push/push.pusher.js";
import type { SessionStopper } from "../features/sessions/sessions.stopper.js";

// The demo never starts nor stops Claude Code: its launcher and its stopper answer a success after a short delay; a
// resume answers the session it resumed, as Claude Code does when it continues the session under its own id.
const DEMO_LAUNCH_DELAY_MS = 800;
const DEMO_STOP_DELAY_MS = 800;

export function createDemoLauncher(delayMs = DEMO_LAUNCH_DELAY_MS): SessionLauncher {
  return {
    launch: () => new Promise((resolve) => setTimeout(() => resolve({ id: "demo1234", sessionId: null }), delayMs)),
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

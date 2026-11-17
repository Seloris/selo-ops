// `worker` BR-01, BR-03 to BR-05, BR-08: the « Vérificateur »'s prompt, its purpose restated with each batch of events,
// since each batch starts with an emptied context (BR-07).

import { launchCallOf } from "../launches/launches.prompt.js";

export const WORKER_TITLE = "Worker Vérificateur";

export interface WorkerEvent {
  sessionId: string;
  project: string;
  folder: string;
  // `worker` BR-03: « Job done », or « Arrêtée » not caused by Selo Ops.
  state: "job-done" | "stopped";
  request: string | null;
  // Null when the export holds no transcript for the session.
  transcript: string | null;
  // Null for a session outside selo: the export has no file for it.
  exportFile: string | null;
}

export interface WorkerPlace {
  // Selo Ops' own checkout, where the fixes start.
  folder: string;
  projectId: string;
  apiUrl: string;
  logFile: string;
}

// The prompt is one argument of `claude`: the launch route's own limit, well under Windows' command line.
export const PROMPT_MAX = 20_000;
const REQUEST_MAX = 300;
const STATE_LABELS = { "job-done": "Job done", stopped: "Arrêtée" } as const;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string) => (text.length > REQUEST_MAX ? `${text.slice(0, REQUEST_MAX - 1)}…` : text);

const eventLine = (e: WorkerEvent, index: number) =>
  [
    `${String(index + 1)}. Session ${e.sessionId} · project ${e.project} · folder ${e.folder} · state « ${STATE_LABELS[e.state]} »`,
    `   Request: ${e.request === null ? "(none readable)" : cut(oneLine(e.request))}`,
    `   Transcript: ${e.transcript ?? "(unknown)"} · Export file: ${e.exportFile ?? "(none: a session outside selo)"}`,
  ].join("\n");

function headerOf({ folder, projectId, apiUrl, logFile }: WorkerPlace): string {
  const call = launchCallOf({ apiUrl, projectId: encodeURIComponent(projectId), body: { folder, command: "/selo-flow:pilot {proposal} --autonomous", title: "{proposal}", isAutoMode: true } });
  return `You are the « Vérificateur », the worker of Selo Ops (its checkout: ${folder}). You check how ended Claude Code sessions went, so that Selo Ops finds its own fixes. Talk to the person in French.

1. Read your proposal log first: ${logFile} (it may not exist yet). Never propose again a fix it marks « lancée » or « refusée ».
2. For each event below, read its session's transcript and export file, read-only. Draft a fix proposal only when an error points to Selo Ops: a wrong state, a missed question or turn end, a hook or export failure, a page that breaks. A session that went well, or whose failure lies in its own project's work, gets none.
3. Write no file but the proposal log, and commit nothing.
4. With no proposal: end your turn, with no question.
5. With proposals: append each to the log, one line \`- {YYYY-MM-DD} — {proposal} — proposée\`. Then ask « Lesquelles lancer ? » with your question tool (AskUserQuestion), one option per proposal, several allowed. Start each chosen proposal as its own session, never one the person did not choose, by posting to Selo Ops' launch:
   ${call}.
   Before your turn ends, set each started proposal's line to « lancée » and each other one to « refusée ».`;
}

// The events that fit, oldest first; those left over wait for the next batch.
export function workerPromptOf(place: WorkerPlace, events: WorkerEvent[]): { prompt: string; sent: number } {
  let prompt = `${headerOf(place)}\n\nEvents, oldest first:`;
  let sent = 0;
  for (const [index, event] of events.entries()) {
    const next = `${prompt}\n${eventLine(event, index)}`;
    if (sent > 0 && next.length > PROMPT_MAX) break;
    prompt = next;
    sent += 1;
  }
  return { prompt, sent };
}

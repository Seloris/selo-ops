import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { jobIdOf } from "./sessions.links.js";
import { afterSent, batchOf, cut, eventSender, field, messageOf, storeOf } from "./sessions.orchestrators.js";
import type { SessionNameRepository, SessionStopRepository } from "./sessions.repository.js";
import type { Session, SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `bug-monitor` BR-01 to BR-06: one session, kept for good, sent each « Job done » as an event and writing the bug list.

export interface BugMonitorConfig {
  // Selo Ops' own checkout: the repository the running API comes from.
  root: string;
  // `bug-monitor` BR-06: the bug list, one JSON file per bug, in Selo Ops' git-ignored local folder.
  bugsDir: string;
}

// `bug-monitor` BR-01, `session` BR-37: its launch's request and its name.
export const BUG_MONITOR_NAME = "Moniteur de bugs";
// `session` BR-37: the first line becomes the monitor's row request, as any reply's does.
export const BUG_EVENTS_TITLE = "Selo Ops : de nouvelles sessions « Job done » à analyser";

const STATE = "bugMonitorState";
const eventSchema = z.object({
  sessionId: z.string(),
  project: z.string(),
  folder: z.string(),
  request: z.string().nullable(),
  recap: z.string().nullable(),
});
export type BugEvent = z.infer<typeof eventSchema>;
// The monitor recorded and its events not sent yet, oldest first, kept across restarts.
const stateSchema = z.object({ sessionId: z.string().nullable(), events: z.array(eventSchema) });
type BugMonitorState = z.infer<typeof stateSchema>;

// `session` BR-28: the recorded monitor, resumed open or closed.
export const bugMonitorIdOf = async (appSettings: Pick<AppSettingsRepository, "read">): Promise<string | null> => stateSchema.safeParse(await appSettings.read(STATE)).data?.sessionId ?? null;

// A monitor missing from one read (a file locked for a moment) is still there: gone after two reads in a row.
const MISSING_TICKS = 2;
// A failed start is tried again a minute later, never on every tick.
const RETRY_MS = 60_000;
const ID_MAX = 200;
const REQUEST_MAX = 300;
const TEXT_MAX = 1_500;

interface Place {
  bugsDir: string;
  apiUrl: string;
}

// Restated in each prompt: the monitor's context may be compacted or cleared between two of them.
function rulesOf({ bugsDir, apiUrl }: Place): string {
  return `You are Selo Ops' bug monitor (« ${BUG_MONITOR_NAME} »). Talk to the person in French. Selo Ops sends you the sessions that entered « Job done »; for each one:

1. Read the session and its conversation through Selo Ops, read-only, with curl in Bash: GET ${apiUrl}/v1/sessions (its entry whose \`id\` matches; GET ${apiUrl}/v1/projects lists the projects) and GET ${apiUrl}/v1/sessions/{id}/conversation.
2. Look for bugs: a defect the session met and left unfixed, or a failure of selo or Selo Ops while it ran (a wrong state, a hook or export failure, a broken step). A session that went well adds none.
3. Read the bug list first: one JSON file per bug in ${bugsDir}. A bug the list already holds with \`status\` "open" is not added again.
4. Add one file per new bug, ${bugsDir}/{id}.json, an object with the keys \`id\` (\`{YYYYMMDD-HHmmss}-{n}\`, the file's name), \`status\` ("open"; "launched", "fixed" and "dismissed" are set later by the person), \`project\` ({ "name", "folder" } of the project its fix belongs to, as Selo Ops lists it; null when none), \`sessionId\` (the session it was found in), \`title\`, \`description\`, \`evidence\`, \`fixPrompt\` (a request for /selo-flow:pilot that would fix it), \`createdAt\` and \`updatedAt\` (ISO 8601).
5. Write nothing but new bug files: never rewrite nor delete one, fix nothing, start no session, commit nothing.`;
}

// `bug-monitor` BR-01: its first prompt.
export const bugMonitorInstructionsOf = (place: Place): string => `${rulesOf(place)}

Wait for Selo Ops' events; between them, answer the person.`;

const eventLines = (e: BugEvent, index: number) =>
  [`${String(index + 1)}. Session ${cut(e.sessionId, ID_MAX)} · project ${cut(e.project, ID_MAX)} · folder ${cut(e.folder, ID_MAX)}`, field("Request", e.request, REQUEST_MAX), field("Recap", e.recap, TEXT_MAX)].join("\n");

// `bug-monitor` BR-04: the oldest events that fit within the bound, those left over for the next prompt.
export const bugEventsPromptOf = (place: Place, events: BugEvent[]) => batchOf(`${BUG_EVENTS_TITLE}\n\n${rulesOf(place)}\n\nEvents, oldest first:`, events, eventLines);

const eventOf = (s: Session, projectNames: Map<string, string>): BugEvent => ({
  sessionId: s.id,
  project: projectNames.get(s.projectId) ?? s.projectId,
  folder: s.folder,
  request: s.request || null,
  recap: s.recap,
});

export function createBugMonitor({
  appSettings,
  stops,
  sessions,
  projects,
  launches,
  names,
  config,
  apiUrl,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch" | "isBugMonitor">;
  stops: Pick<SessionStopRepository, "list">;
  sessions: Pick<SessionService, "reply">;
  projects: Pick<ProjectService, "projectIdOf">;
  launches: Pick<LaunchService, "launch">;
  names: Pick<SessionNameRepository, "save">;
  config: BugMonitorConfig;
  apiUrl: string;
  clock: Clock;
}) {
  const update = storeOf<BugMonitorState>(appSettings, STATE, stateSchema, { sessionId: null, events: [] });
  const place = { bugsDir: config.bugsDir, apiUrl };
  const inFlight = new Set<string>();
  // One start at a time, whatever the watch: a launch takes up to 30 s.
  let isStarting = false;

  return {
    // On the watch's tick: `changed` are the sessions whose state the watch saw change, none at its baseline (BR-03).
    watch() {
      let missing = 0;
      let startAt = 0;
      const sender = eventSender({ sessions, stops, clock, inFlight, label: "bug monitor" });

      // `bug-monitor` BR-01: through the launch, as any CLI session; not awaited by the tick.
      const start = async () => {
        if (isStarting || clock.now().getTime() < startAt) return;
        isStarting = true;
        try {
          const projectId = projects.projectIdOf(config.root);
          if (projectId === null) throw new Error(`the export lists no project for ${config.root}`);
          const launched = await launches.launch(projectId, { folder: config.root, command: bugMonitorInstructionsOf(place), title: BUG_MONITOR_NAME, isAutoMode: true });
          // shortcut: a monitor Claude Code did not name, or with no job id (never listed before the export sees it, so it
          // could be forgotten as missing), cannot be followed, and another starts a minute later; upgrade if seen.
          if (launched.sessionId === null || jobIdOf(launched.id) === null) {
            startAt = clock.now().getTime() + RETRY_MS;
            return;
          }
          const sessionId = launched.sessionId;
          await update((state) => ({ ...state, sessionId }));
          missing = 0;
          // `session` BR-37: written to the store directly, the monitor not being listed yet; a failure leaves it unnamed.
          await names.save({ sessionId, name: BUG_MONITOR_NAME, updatedAt: clock.now() }).catch((error: unknown) => console.error("bug monitor not named:", messageOf(error)));
        } catch (error) {
          startAt = clock.now().getTime() + RETRY_MS;
          console.error("bug monitor not started:", messageOf(error));
        } finally {
          isStarting = false;
        }
      };

      return {
        async tick(list: SessionsResponse, changed: Session[]): Promise<void> {
          // A failure never costs the tick its other work.
          try {
            const isMonitorOn = await appSettings.isBugMonitor();
            const isOn = isMonitorOn && (await appSettings.isCliLaunch());
            const projectNames = new Map(list.projects.map((p) => [p.id, p.name]));
            let monitor: Session | undefined;
            const state = await update((before) => {
              const found = list.sessions.find((s) => s.id === before.sessionId);
              missing = before.sessionId !== null && found === undefined ? missing + 1 : 0;
              // `bug-monitor` BR-02: forgotten once the person archived it or once missing two reads in a row; its events
              // go to the next one.
              const sessionId = found?.isArchived === true || missing >= MISSING_TICKS ? null : before.sessionId;
              monitor = sessionId === null ? undefined : found;
              // `bug-monitor` BR-03: switched off, no event; the CLI mode off still queues them, sent once it is on (BR-04).
              const added = isMonitorOn ? changed.filter((s) => s.state === "job-done" && s.id !== before.sessionId).map((s) => eventOf(s, projectNames)) : [];
              return { sessionId, events: [...before.events, ...added] };
            });
            // `bug-monitor` BR-02: switched off, the recorded monitor stays as it is and is sent nothing.
            if (!isOn) return;
            if (state.sessionId === null) {
              void start();
              return;
            }
            if (monitor === undefined || state.events.length === 0 || !(await sender.readiness())(monitor)) return;
            const { prompt, sent } = bugEventsPromptOf(place, state.events);
            const sentEvents = state.events.slice(0, sent);
            void sender.send(monitor, prompt, () => update((s) => ({ ...s, events: afterSent(s.events, sentEvents) })));
          } catch (error) {
            console.error("bug monitor failed:", messageOf(error));
          }
        },
      };
    },
  };
}

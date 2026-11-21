import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { QA_TESTER_INSTRUCTIONS, qaTesterNameOf, RESEARCHER_ROLE, QA_TESTER_ROLE, researcherInstructionsOf, researcherNameOf } from "../launches/launches.prompt.js";
import type { SessionLauncher } from "../launches/launches.launcher.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import type { AppSettingsRepository } from "../settings/settings.repository.js";
import { launchModelSchema, type LaunchModel } from "../settings/settings.models.js";
import { agentModelOf } from "./sessions.agents.js";
import { FRESH_START_TOKENS, keptSessionIdOf, presenceOf, successorMover } from "./sessions.bugmonitor.js";
import { AGENT_RESUME_TITLE, messageOf, NO_RUN_YET, storeOf } from "./sessions.orchestrators.js";
import type { SessionLinkRepository, SessionNameRepository, SessionParentRepository } from "./sessions.repository.js";
import type { Session, SessionsResponse } from "./sessions.schema.js";
import type { SessionService } from "./sessions.service.js";

// `researcher` BR-01, BR-02, `qa` BR-06: a project's researcher and qa-tester, kept per project as a dev agent is, asleep
// by default, woken by a question or a recette (or the person's switch), put back to sleep once done.

export type SleeperKind = "researcher" | "qaTester";
export const SLEEPER_KINDS: readonly SleeperKind[] = ["researcher", "qaTester"];
export const isSleeperKind = (kind: string): kind is SleeperKind => (SLEEPER_KINDS as readonly string[]).includes(kind);

const STATES: Record<SleeperKind, string> = { researcher: "researchers", qaTester: "qaTesters" };
// Each project's agent of that kind; `predecessors`: the sessions it went on from after a `/clear` (`dev-agent` BR-05).
// `model`: the one it was started on when a prompt named it (`qa` BR-07; null: « Selon Claude Code »), absent otherwise.
const stateSchema = z.record(z.string(), z.object({ sessionId: z.string(), predecessors: z.array(z.string()).default([]), model: launchModelSchema.optional() }));
type SleepersState = z.infer<typeof stateSchema>;

// Their switch, by project id: the kinds awake; absent, asleep (`researcher` BR-02).
const AWAKE = "awakeAgents";
const awakeSchema = z.record(z.string(), z.array(z.enum(["researcher", "qaTester"])));
type Awake = z.infer<typeof awakeSchema>;

export const isAwake = async (appSettings: Pick<AppSettingsRepository, "read">, projectId: string, kind: SleeperKind): Promise<boolean> =>
  ((awakeSchema.safeParse(await appSettings.read(AWAKE)).data ?? {})[projectId] ?? []).includes(kind);
export const sleepersByProjectOf = async (appSettings: Pick<AppSettingsRepository, "read">, kind: SleeperKind): Promise<Record<string, string>> =>
  Object.fromEntries(Object.entries(stateSchema.safeParse(await appSettings.read(STATES[kind])).data ?? {}).map(([projectId, a]) => [projectId, a.sessionId]));
// `session` BR-28: the recorded agents of that kind, resumed open or closed.
export const sleeperIdsOf = async (appSettings: Pick<AppSettingsRepository, "read">, kind: SleeperKind): Promise<Set<string>> => new Set(Object.values(await sleepersByProjectOf(appSettings, kind)));

// Nothing to stop or archive (closed, not a CLI session, no job id, gone) is no failure: a kept agent is often idle or
// closed; a stop already running, or a launch not seen yet, is.
const NOTHING_TO_STOP = new Set(["session_closed", "not_cli_session", "no_job_id"]);
export const quietly = (action: Promise<void>) =>
  action.catch((error: unknown) => {
    if (!(error instanceof NotFoundError || (error instanceof ConflictError && NOTHING_TO_STOP.has(error.code)))) throw error;
  });

// At work: a question or a recette sent now would stop its turn.
export const AT_WORK = new Set<Session["state"]>(["working", "starting", "start-blocked"]);
// `researcher` BR-03: Claude Code's file-writing tools, refused at its start.
export const READ_ONLY = ["Edit", "Write", "NotebookEdit"];
const ROLES: Record<SleeperKind, string> = { researcher: RESEARCHER_ROLE, qaTester: QA_TESTER_ROLE };

export function createSleepers({
  appSettings,
  projects,
  launches,
  launcher,
  links,
  names,
  parents,
  sessions,
  seloOpsRoot,
  clock,
}: {
  appSettings: Pick<AppSettingsRepository, "read" | "write" | "isCliLaunch" | "sessionModel">;
  projects: Pick<ProjectService, "rootOf" | "launchTarget" | "projectIdOf">;
  launches: Pick<LaunchService, "launch">;
  launcher: Pick<SessionLauncher, "currentSessionOf">;
  links: Pick<SessionLinkRepository, "list" | "saveMany">;
  names: Pick<SessionNameRepository, "list" | "save" | "remove">;
  parents: Pick<SessionParentRepository, "moveChildren">;
  sessions: Pick<SessionService, "list" | "reply" | "stop" | "archive" | "runlessRootOf">;
  // Selo Ops' own checkout: its researcher alone may propose a « Bug » (`researcher` BR-03).
  seloOpsRoot: string;
  clock: Clock;
}) {
  const stores = { researcher: storeOf<SleepersState>(appSettings, STATES.researcher, stateSchema, {}), qaTester: storeOf<SleepersState>(appSettings, STATES.qaTester, stateSchema, {}) };
  const updateAwake = storeOf<Awake>(appSettings, AWAKE, awakeSchema, {});
  const toSuccessor = successorMover({ links, launcher, names, parents });
  // One start at a time per project and kind: a question and the switch at once get the same session.
  const starting = new Map<string, Promise<string>>();

  const setAwake = (projectId: string, kind: SleeperKind, isOn: boolean) =>
    updateAwake((state) => {
      const others = (state[projectId] ?? []).filter((k) => k !== kind);
      const next = isOn ? [...others, kind] : others;
      const rest = Object.fromEntries(Object.entries(state).filter(([id]) => id !== projectId));
      return next.length === 0 ? rest : { ...rest, [projectId]: next };
    });

  const recordedOf = async (projectId: string, kind: SleeperKind): Promise<string | null> => (await stores[kind]((state) => state))[projectId]?.sessionId ?? null;

  // `model`: named for this start alone (`qa` BR-07); absent, the agent's own (`session` BR-50).
  const start = async (projectId: string, kind: SleeperKind, prompt: string | null, model?: LaunchModel): Promise<string> => {
    const root = projects.rootOf(projectId);
    const project = projects.launchTarget(projectId, root).name;
    const isResearcher = kind === "researcher";
    // The qa-tester's recette opens with selo's `try` command, which must stay first to run.
    const command = isResearcher
      ? [researcherInstructionsOf({ isSeloOps: projects.projectIdOf(seloOpsRoot) === projectId }), prompt].filter((p) => p !== null).join("\n\n")
      : (prompt ?? QA_TESTER_INSTRUCTIONS);
    const launched = await launches.launch(
      projectId,
      { folder: root, command, title: ROLES[kind], isAutoMode: true, name: isResearcher ? researcherNameOf(project) : qaTesterNameOf(project), ...(model === undefined ? {} : { model }) },
      // shortcut: refused at its start only, a resume taking no option (`session` BR-29); its instructions hold it after.
      { agent: kind, ...(isResearcher ? { disallowedTools: READ_ONLY } : {}) },
    );
    const sessionId = keptSessionIdOf(launched);
    if (sessionId === null) throw new AppError(502, "agent_unnamed", "Claude Code started the agent without naming its session or its job");
    await stores[kind]((state) => ({ ...state, [projectId]: { sessionId, predecessors: [], ...(model === undefined ? {} : { model }) } }));
    return sessionId;
  };

  const startOnce = (projectId: string, kind: SleeperKind, prompt: string | null, model?: LaunchModel): Promise<string> => {
    const key = `${kind}:${projectId}`;
    let pending = starting.get(key);
    if (pending === undefined) {
      pending = start(projectId, kind, prompt, model).finally(() => starting.delete(key));
      starting.set(key, pending);
    }
    return pending;
  };

  return {
    recordedOf,
    recorded: (kind: SleeperKind) => sleepersByProjectOf(appSettings, kind),

    // `researcher` BR-02: switched on, its session resumed with `prompt` (or `AGENT_RESUME_TITLE` when only stopped), else a
    // new one started with it, started fresh once its context passed 150 000 tokens; refused while the CLI mode is off.
    // `fromRunId`: the run the session was at before, its reply being a later run's; null for a new session.
    // `model`, `qa` BR-07: named for this prompt alone, else the agent's own; a session started on another one is replaced
    // by one started on it, a resume taking no option (`session` BR-29).
    async wake(projectId: string, kind: SleeperKind, prompt: string | null, model?: LaunchModel): Promise<{ sessionId: string; fromRunId: string | null }> {
      projects.rootOf(projectId);
      if (!(await appSettings.isCliLaunch())) throw new ConflictError("cli_launch_off", "« Lancer les sessions en CLI » is off");
      await setAwake(projectId, kind, true);
      const entry = (await stores[kind]((state) => state))[projectId];
      const recorded = entry?.sessionId ?? null;
      if (recorded !== null) {
        const session = (await sessions.list()).sessions.find((s) => s.id === recorded);
        let isOtherModel = false;
        if (model !== undefined || entry?.model !== undefined) {
          const own = await agentModelOf(appSettings, projectId, kind);
          const effective = own === "default" ? await appSettings.sessionModel() : own;
          isOtherModel = (model === undefined ? effective : model) !== (entry?.model === undefined ? effective : entry.model);
        }
        const isFresh = (isOtherModel || (session?.contextTokens != null && session.contextTokens > FRESH_START_TOKENS)) && session !== undefined && !AT_WORK.has(session.state);
        if (session === undefined && sessions.runlessRootOf(recorded) !== null) {
          if (prompt !== null) await sessions.reply(recorded, { prompt, runId: NO_RUN_YET });
          return { sessionId: recorded, fromRunId: NO_RUN_YET };
        }
        if (session !== undefined && !isFresh) {
          if (AT_WORK.has(session.state)) {
            if (prompt !== null) throw new ConflictError("agent_busy", "The agent is at work");
            return { sessionId: recorded, fromRunId: session.runId };
          }
          if (prompt === null && session.state !== "stopped") return { sessionId: recorded, fromRunId: session.runId };
          await sessions.reply(recorded, { prompt: prompt ?? AGENT_RESUME_TITLE, runId: session.runId });
          return { sessionId: recorded, fromRunId: session.runId };
        }
        if (isFresh) {
          const next = await startOnce(projectId, kind, prompt, model);
          await quietly(sessions.archive(recorded));
          return { sessionId: next, fromRunId: null };
        }
      }
      return { sessionId: await startOnce(projectId, kind, prompt, model), fromRunId: null };
    },

    // `researcher` BR-02: its switch off and its session stopped once nothing waits for it.
    async sleep(projectId: string, kind: SleeperKind): Promise<void> {
      await setAwake(projectId, kind, false);
      const recorded = await recordedOf(projectId, kind);
      if (recorded === null) return;
      const session = (await sessions.list()).sessions.find((s) => s.id === recorded);
      if (session?.canStop === true) await quietly(sessions.stop(recorded));
    },

    // `dev-agent` BR-06: a new one started in place of the old one, which the caller archives.
    replace: (projectId: string, kind: SleeperKind) => startOnce(projectId, kind, null),

    // On the watch's tick: a `/clear` followed (`dev-agent` BR-05), an agent archived or missing two reads in a row forgotten.
    watch() {
      const presences = new Map<string, ReturnType<typeof presenceOf>>();
      const presenceFor = (key: string) => presences.get(key) ?? presences.set(key, presenceOf(clock)).get(key)!;
      return {
        async tick(list: SessionsResponse): Promise<void> {
          for (const kind of SLEEPER_KINDS) {
            try {
              for (const [projectId, agent] of Object.entries(await stores[kind]((state) => state))) {
                const next = await toSuccessor(agent.sessionId, agent.predecessors).catch((error: unknown) => {
                  console.error(`${kind} successor not recorded:`, messageOf(error));
                  return null;
                });
                if (next === null) continue;
                await stores[kind]((state) => {
                  const a = state[projectId];
                  return a?.sessionId === agent.sessionId ? { ...state, [projectId]: { ...a, sessionId: next, predecessors: [...a.predecessors, agent.sessionId] } } : state;
                });
                presenceFor(`${kind}:${projectId}`).reset(true);
              }
              await stores[kind]((state) =>
                Object.fromEntries(
                  Object.entries(state).filter(([projectId, { sessionId }]) => {
                    const key = `${kind}:${projectId}`;
                    const found = list.sessions.find((s) => s.id === sessionId);
                    const isForgotten = presenceFor(key).isForgotten(found, found === undefined && sessions.runlessRootOf(sessionId) !== null);
                    if (isForgotten) presences.delete(key);
                    return !isForgotten;
                  }),
                ),
              );
            } catch (error) {
              console.error(`${kind} agents failed:`, messageOf(error));
            }
          }
        },
      };
    },
  };
}

export type Sleepers = ReturnType<typeof createSleepers>;

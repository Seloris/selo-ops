import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { QA_REPORT_FENCE, QA_WORKTREES, qaCommandOf, qaFixRequestOf } from "../launches/launches.prompt.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import { presenceOf } from "../sessions/sessions.bugmonitor.js";
import type { DevAgents } from "../sessions/sessions.devagents.js";
import { messageOf } from "../sessions/sessions.orchestrators.js";
import type { Agent, ConversationMessage, DevLaunch, Session, SessionsResponse } from "../sessions/sessions.schema.js";
import type { SessionService } from "../sessions/sessions.service.js";
import type { QaHandoffRepository, QaRunRepository } from "./qa.repository.js";
import { QA_SEVERITIES, qaCheckSchema, type LaunchQa, type QaCheck, type QaRunDetail, type QaRunView } from "./qa.schema.js";
import type { QaRun } from "./qa.table.js";

// `qa` BR-04: the report as the recette writes it; `severity` may be left out for a check that is no « KO ».
const reportInputSchema = z.object({
  summary: z.string(),
  checks: z.array(
    qaCheckSchema
      .extend({ title: z.string().trim().min(1), severity: z.enum(QA_SEVERITIES).nullish() })
      .refine((c) => (c.verdict === "failed") === (c.severity !== undefined && c.severity !== null), "A failed check has a severity, no other has one"),
  ),
});

export interface QaReport {
  summary: string;
  checks: QaCheck[];
}

// `qa` BR-04, `researcher` BR-03: the body of the last fenced block named `fence` in the last message of Claude with text,
// its fences at a line start (a JSON string never holds a raw newline); undefined when it holds none.
export function lastFencedBlockOf(messages: ConversationMessage[], fence: string): string | undefined {
  const last = messages.filter((m) => m.role === "claude" && m.parts.some((p) => p.kind === "text")).at(-1);
  const text = last?.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n\n") ?? "";
  return [...text.matchAll(new RegExp(String.raw`^\`\`\`${fence}[ \t]*\r?\n([\s\S]*?)\r?\n\`\`\`[ \t]*$`, "gm"))].at(-1)?.[1];
}

// `qa` BR-04, BR-05: the report of the last message of Claude with text; none when it holds no block, malformed when its
// last block is no well-formed report. The done footer after it changes nothing.
export function reportOf(messages: ConversationMessage[]): { report: QaReport | null; isMalformed: boolean } {
  const body = lastFencedBlockOf(messages, QA_REPORT_FENCE);
  if (body === undefined) return { report: null, isMalformed: false };
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { report: null, isMalformed: true };
  }
  const parsed = reportInputSchema.safeParse(json);
  if (!parsed.success) return { report: null, isMalformed: true };
  return { report: { summary: parsed.data.summary, checks: parsed.data.checks.map((c) => ({ ...c, severity: c.severity ?? null })) }, isMalformed: false };
}

// `qa` BR-05: a session that ended; the person's archive keeps its state.
const ENDED = new Set<Session["state"]>(["job-done", "stopped"]);
// Still at work: no last message to read yet.
const AT_WORK = new Set<Session["state"]>(["working", "starting"]);
// `qa` BR-05: the recette's turn that ended, its reply there to read.
const REPLIED = new Set<Session["state"]>(["turn-ended", "job-done", "awaiting-commit", "stopped"]);
// A just-launched session is listed only once its first run is in the export: unlisted, it is gone only past this.
const UNLISTED_GRACE_MS = 5 * 60_000;

const countsOf = (report: QaReport | null) => {
  const count = (verdict: QaCheck["verdict"]) => report?.checks.filter((c) => c.verdict === verdict).length ?? 0;
  return report === null ? null : { passed: count("passed"), failed: count("failed"), blocked: count("blocked") };
};

export function createQaService({
  projects,
  sessions,
  launches,
  runs,
  handoffs,
  devAgents,
  clock,
}: {
  projects: Pick<ProjectService, "rootOf" | "launchTarget">;
  sessions: Pick<SessionService, "list" | "lastExchange">;
  launches: Pick<LaunchService, "launch">;
  runs: QaRunRepository;
  handoffs: QaHandoffRepository;
  devAgents: Pick<DevAgents, "handOff">;
  clock: Clock;
}) {
  // The report of a session's state at one update: past recettes are polled every 5 s, their transcripts read once.
  // shortcut: never pruned, one entry per recette and update; upgrade if the API runs for months.
  const reports = new Map<string, { report: QaReport | null; isMalformed: boolean }>();
  // One launch at a time per project, so that two clicks never take the same worktree.
  const launching = new Set<string>();

  const readNow = async (sessionId: string): Promise<{ report: QaReport | null; isMalformed: boolean }> => {
    try {
      const { page } = await sessions.lastExchange(sessionId);
      return page === null ? { report: null, isMalformed: false } : reportOf(page.messages);
    } catch (error) {
      // A session the server no longer finds has no report; the list still shows the others.
      if (!(error instanceof NotFoundError)) throw error;
      return { report: null, isMalformed: false };
    }
  };
  const readReport = async (sessionId: string, key: string) => {
    const known = reports.get(key);
    if (known !== undefined) return known;
    const read = await readNow(sessionId);
    reports.set(key, read);
    return read;
  };

  // `qa` BR-05: a well-formed report wins whatever the state; else « Sans rapport » once ended or gone for good, « En cours »
  // otherwise. A recette with its session recorded reads what its settling kept.
  const viewOf = async (run: QaRun, session: Session | undefined): Promise<{ view: QaRunView; report: QaReport | null }> => {
    const base = { id: run.sessionId, sessionId: run.agentSessionId ?? run.sessionId, mode: run.mode, request: run.request, launchedAt: run.launchedAt.toISOString() };
    if (run.agentSessionId !== null) {
      const report = run.report ?? null;
      return { view: { ...base, state: run.outcome ?? "running", isMalformed: run.isMalformed, counts: countsOf(report) }, report };
    }
    const isAtWork = session !== undefined && AT_WORK.has(session.state);
    const { report, isMalformed } = isAtWork ? { report: null, isMalformed: false } : await readReport(run.sessionId, `${run.sessionId}@${session?.updatedAt ?? "gone"}@${session?.state ?? ""}`);
    const isGone = session === undefined && clock.now().getTime() - run.launchedAt.getTime() >= UNLISTED_GRACE_MS;
    const isEnded = isGone || (session !== undefined && ENDED.has(session.state));
    return { view: { ...base, state: report !== null ? "reported" : isEnded ? "no-report" : "running", isMalformed, counts: countsOf(report) }, report };
  };

  const findRun = async (projectId: string, runId: string): Promise<QaRun> => {
    projects.rootOf(projectId);
    const run = await runs.find(projectId, runId);
    if (run === null) throw new NotFoundError("Recette", runId);
    return run;
  };

  const detailOf = async (run: QaRun): Promise<{ view: QaRunView; report: QaReport | null }> =>
    viewOf(run, run.agentSessionId !== null ? undefined : (await sessions.list()).sessions.find((s) => s.id === run.sessionId));

  return {
    // `qa` BR-01, BR-03: its own session, in the project's checkout, in auto mode, on « Modèle du qa-tester » or the model
    // named (BR-07), testing in a worktree no running recette of the project holds; refused when both are held, or while the
    // CLI mode is off (the launch's own refusal).
    async launch(projectId: string, input: LaunchQa) {
      const root = projects.rootOf(projectId);
      if (launching.has(projectId)) throw new ConflictError("qa_running", "A recette of this project is starting");
      launching.add(projectId);
      try {
        const held = new Set((await runs.listUnsettled()).filter((r) => r.projectId === projectId).map((r) => r.worktree ?? "qa"));
        const worktree = QA_WORKTREES.find((w) => !held.has(w));
        if (worktree === undefined) throw new ConflictError("qa_running", `${String(QA_WORKTREES.length)} recettes of this project are running`);
        const request = input.mode === "targeted" ? input.request : null;
        const launched = await launches.launch(
          projectId,
          { folder: root, command: qaCommandOf({ mode: input.mode, request, worktree }), title: request ?? "Recette libre", isAutoMode: true, ...(input.model === undefined ? {} : { model: input.model }) },
          { agent: "qaTester" },
        );
        if (launched.sessionId === null) throw new AppError(502, "agent_unnamed", "Claude Code started the recette without naming its session");
        await runs.save({ sessionId: randomUUID(), projectId, mode: input.mode, request, launchedAt: clock.now(), agentSessionId: launched.sessionId, sentFromRunId: null, outcome: null, isMalformed: false, report: null, worktree });
        return launched;
      } finally {
        launching.delete(projectId);
      }
    },

    // `workbench` FR-29: one read of the sessions for the whole list.
    async list(projectId: string): Promise<QaRunView[]> {
      projects.rootOf(projectId);
      const rows = await runs.listByProject(projectId);
      if (rows.length === 0) return [];
      const byId = new Map((await sessions.list()).sessions.map((s) => [s.id, s]));
      return Promise.all(rows.map(async (row) => (await viewOf(row, byId.get(row.sessionId))).view));
    },

    // sessions-live FR-132: each project's latest recette.
    async lastRecettes(): Promise<Map<string, NonNullable<Agent["lastRecette"]>>> {
      const latest = new Map<string, NonNullable<Agent["lastRecette"]>>();
      for (const run of await runs.listOfAgents()) {
        if (latest.has(run.projectId)) continue;
        latest.set(run.projectId, { mode: run.mode, request: run.request, launchedAt: run.launchedAt.toISOString(), state: run.outcome ?? "running", counts: countsOf(run.report ?? null) });
      }
      return latest;
    },

    // `workbench` FR-31, FR-32.
    async detail(projectId: string, runId: string): Promise<QaRunDetail> {
      const run = await findRun(projectId, runId);
      const { report, view } = await detailOf(run);
      if (report === null) return { ...view, report: null };
      const handed = new Map((await handoffs.listBySessions([runId])).map((h) => [h.checkIndex, h.handedAt.toISOString()]));
      return { ...view, report: { summary: report.summary, checks: report.checks.map((c, i) => ({ ...c, handedAt: handed.get(i) ?? null })) } };
    },

    // `workbench` FR-32: a « KO » check of the report as it reads now, handed once; the claim released when the hand-off fails.
    async handOff(projectId: string, runId: string, index: number, launch?: DevLaunch): Promise<{ devAgentId: string }> {
      const run = await findRun(projectId, runId);
      const check = (await detailOf(run)).report?.checks[index];
      if (check === undefined) throw new NotFoundError("Check", index);
      if (check.verdict !== "failed") throw new ConflictError("qa_check_not_failed", "Only a « KO » check is handed to the dev agent");
      if (!(await handoffs.claim({ sessionId: runId, checkIndex: index, handedAt: clock.now() }))) throw new ConflictError("already_handed", "This check was handed to the dev agent already");
      try {
        return await devAgents.handOff(projectId, { request: qaFixRequestOf({ sessionId: run.agentSessionId ?? run.sessionId, check }), ...(launch === undefined ? {} : { launch }) });
      } catch (error) {
        await handoffs.release(runId, index);
        throw error;
      }
    },

    // `qa` BR-05: on the watch's tick, each recette settled once its reply ended, its session stopped or gone for good
    // (missing two reads in a row past the grace), its report kept.
    watch() {
      const presences = new Map<string, ReturnType<typeof presenceOf>>();
      const presenceFor = (key: string) => presences.get(key) ?? presences.set(key, presenceOf(clock)).get(key)!;
      return {
        async tick(list: SessionsResponse): Promise<void> {
          try {
            for (const run of await runs.listUnsettled()) {
              const session = list.sessions.find((s) => s.id === run.agentSessionId);
              // Only its absence counts: an archived session is read as present.
              const isMissing = presenceFor(run.sessionId).isForgotten(session && { isArchived: false }, false);
              const isGone = isMissing && clock.now().getTime() - run.launchedAt.getTime() >= UNLISTED_GRACE_MS;
              // A session outside selo is its process before the export holds its first run: idle there is not a reply.
              const hasReplied = session !== undefined && !session.isOutsideSelo && session.runId !== run.sentFromRunId && REPLIED.has(session.state);
              if (!hasReplied && !isGone) continue;
              const read = hasReplied ? await readNow(session.id) : { report: null, isMalformed: false };
              await runs.settle(run.sessionId, { outcome: read.report === null ? "no-report" : "reported", isMalformed: read.isMalformed, report: read.report });
              presences.delete(run.sessionId);
            }
          } catch (error) {
            console.error("recettes failed:", messageOf(error));
          }
        },
      };
    },
  };
}

export type QaService = ReturnType<typeof createQaService>;

import { z } from "zod";
import type { Clock } from "../../shared/clock.js";
import { AppError, ConflictError, NotFoundError } from "../../shared/errors.js";
import { QA_REPORT_FENCE, qaCommandOf, qaFixRequestOf, qaNameOf } from "../launches/launches.prompt.js";
import type { LaunchService } from "../launches/launches.service.js";
import type { ProjectService } from "../projects/projects.service.js";
import { keptSessionIdOf } from "../sessions/sessions.bugmonitor.js";
import type { DevAgents } from "../sessions/sessions.devagents.js";
import type { ConversationMessage, Session } from "../sessions/sessions.schema.js";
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

// The last fenced block of that name, its fences at a line start: a JSON string never holds a raw newline.
const FENCED = new RegExp(String.raw`^\`\`\`${QA_REPORT_FENCE}[ \t]*\r?\n([\s\S]*?)\r?\n\`\`\`[ \t]*$`, "gm");

// `qa` BR-04, BR-05: the report of the last message of Claude with text; none when it holds no block, malformed when its
// last block is no well-formed report. The done footer after it changes nothing.
export function reportOf(messages: ConversationMessage[]): { report: QaReport | null; isMalformed: boolean } {
  const last = messages.filter((m) => m.role === "claude" && m.parts.some((p) => p.kind === "text")).at(-1);
  const text = last?.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n\n") ?? "";
  const body = [...text.matchAll(FENCED)].at(-1)?.[1];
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
// A just-launched session is listed only once its first run is in the export: unlisted, it is gone only past this.
const UNLISTED_GRACE_MS = 5 * 60_000;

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

  const readReport = async (sessionId: string, key: string) => {
    const known = reports.get(key);
    if (known !== undefined) return known;
    let read: { report: QaReport | null; isMalformed: boolean };
    try {
      const { page } = await sessions.lastExchange(sessionId);
      read = page === null ? { report: null, isMalformed: false } : reportOf(page.messages);
    } catch (error) {
      // A session the server no longer finds has no report; the list still shows the others.
      if (!(error instanceof NotFoundError)) throw error;
      read = { report: null, isMalformed: false };
    }
    reports.set(key, read);
    return read;
  };

  // `qa` BR-05: a well-formed report wins whatever the state; else « Sans rapport » once ended or gone for good, « En cours » otherwise.
  const viewOf = async (run: QaRun, session: Session | undefined): Promise<{ view: QaRunView; report: QaReport | null }> => {
    const isAtWork = session !== undefined && AT_WORK.has(session.state);
    const { report, isMalformed } = isAtWork ? { report: null, isMalformed: false } : await readReport(run.sessionId, `${run.sessionId}@${session?.updatedAt ?? "gone"}@${session?.state ?? ""}`);
    const isGone = session === undefined && clock.now().getTime() - run.launchedAt.getTime() >= UNLISTED_GRACE_MS;
    const isEnded = isGone || (session !== undefined && ENDED.has(session.state));
    const count = (verdict: QaCheck["verdict"]) => report?.checks.filter((c) => c.verdict === verdict).length ?? 0;
    const view: QaRunView = {
      sessionId: run.sessionId,
      mode: run.mode,
      request: run.request,
      launchedAt: run.launchedAt.toISOString(),
      state: report !== null ? "reported" : isEnded ? "no-report" : "running",
      isMalformed,
      counts: report === null ? null : { passed: count("passed"), failed: count("failed"), blocked: count("blocked") },
    };
    return { view, report };
  };

  const findRun = async (projectId: string, sessionId: string): Promise<QaRun> => {
    projects.rootOf(projectId);
    const run = await runs.find(projectId, sessionId);
    if (run === null) throw new NotFoundError("Recette", sessionId);
    return run;
  };

  const detailOf = async (run: QaRun): Promise<{ view: QaRunView; report: QaReport | null }> =>
    viewOf(run, (await sessions.list()).sessions.find((s) => s.id === run.sessionId));

  return {
    // `qa` BR-01: started through Selo Ops' launch in the project's checkout, in auto mode, no parent; the launch refuses
    // while the CLI mode is off.
    async launch(projectId: string, input: LaunchQa) {
      const root = projects.rootOf(projectId);
      const request = input.mode === "targeted" ? input.request : null;
      const launched = await launches.launch(projectId, {
        folder: root,
        command: qaCommandOf({ mode: input.mode, request }),
        title: request ?? "Recette libre (30 min)",
        isAutoMode: true,
        name: qaNameOf(projects.launchTarget(projectId, root).name),
      });
      // shortcut: a recette Claude Code started without naming its session or its job runs unrecorded; upgrade if seen.
      const sessionId = keptSessionIdOf(launched);
      if (sessionId === null) throw new AppError(502, "qa_unrecorded", "Claude Code started the recette without naming its session or its job");
      await runs.save({ sessionId, projectId, mode: input.mode, request, launchedAt: clock.now() });
      return launched;
    },

    // `workbench` FR-29: one read of the sessions for the whole list.
    async list(projectId: string): Promise<QaRunView[]> {
      projects.rootOf(projectId);
      const rows = await runs.listByProject(projectId);
      if (rows.length === 0) return [];
      const byId = new Map((await sessions.list()).sessions.map((s) => [s.id, s]));
      return Promise.all(rows.map(async (row) => (await viewOf(row, byId.get(row.sessionId))).view));
    },

    // `workbench` FR-31, FR-32.
    async detail(projectId: string, sessionId: string): Promise<QaRunDetail> {
      const run = await findRun(projectId, sessionId);
      const { report, view } = await detailOf(run);
      if (report === null) return { ...view, report: null };
      const handed = new Map((await handoffs.listBySessions([sessionId])).map((h) => [h.checkIndex, h.handedAt.toISOString()]));
      return { ...view, report: { summary: report.summary, checks: report.checks.map((c, i) => ({ ...c, handedAt: handed.get(i) ?? null })) } };
    },

    // `workbench` FR-32: a « KO » check of the report as it reads now, handed once; the claim released when the hand-off fails.
    async handOff(projectId: string, sessionId: string, index: number): Promise<{ devAgentId: string }> {
      const run = await findRun(projectId, sessionId);
      const check = (await detailOf(run)).report?.checks[index];
      if (check === undefined) throw new NotFoundError("Check", index);
      if (check.verdict !== "failed") throw new ConflictError("qa_check_not_failed", "Only a « KO » check is handed to the dev agent");
      if (!(await handoffs.claim({ sessionId, checkIndex: index, handedAt: clock.now() }))) throw new ConflictError("already_handed", "This check was handed to the dev agent already");
      try {
        return await devAgents.handOff(projectId, { request: qaFixRequestOf({ sessionId, check }) });
      } catch (error) {
        await handoffs.release(sessionId, index);
        throw error;
      }
    },
  };
}

export type QaService = ReturnType<typeof createQaService>;

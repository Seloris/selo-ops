import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import type { Database } from "../../db/client.js";
import type { Proposal } from "./questions.schema.js";
import { questions, type Question } from "./questions.table.js";

export type QuestionOutcome = Pick<
  Question,
  "state" | "answer" | "error" | "errorDetail" | "model" | "durationMs" | "inputTokens" | "cacheReadTokens" | "cacheWriteTokens" | "outputTokens" | "proposals" | "answeredAt"
>;

// One file's questions, or those on all the specs or on the whole project, or every one (sessions-live FR-130).
export type QuestionScope = { path: string } | { kind: "specs" | "project" | "all" };

export interface QuestionRepository {
  // Newest first.
  list(projectId: string, scope: QuestionScope): Promise<Question[]>;
  find(id: string): Promise<Question | undefined>;
  insert(question: Question): Promise<void>;
  // Every question « En cours », and those still « En file », oldest first (`researcher` BR-06).
  listRunning(): Promise<Question[]>;
  listQueued(): Promise<Question[]>;
  // `researcher` BR-06: the sessions that answered or answer a question, read as research sessions.
  agentSessionIds(): Promise<Set<string>>;
  // `ticket` BR-10: each research session started as the successor of a gone one, mapped to that earlier session.
  successions(): Promise<Map<string, string>>;
  // `researcher` BR-11: each research session's newest answered question, bug researches aside.
  answeredBySession(): Promise<Map<string, Pick<Question, "id" | "developedAt">>>;
  // `researcher` BR-11: the id of a research session's newest question, bug researches aside, whatever its state.
  newestIn(sessionId: string): Promise<string | undefined>;
  // Only a question still queued: one deleted meanwhile stays deleted.
  start(id: string, sent: Pick<Question, "agentSessionId" | "sentFromRunId" | "startedAt">): Promise<void>;
  // Only a question still queued or running: one deleted meanwhile stays deleted.
  finish(id: string, outcome: QuestionOutcome): Promise<void>;
  setProposals(id: string, proposals: Proposal[]): Promise<void>;
  // `researcher` BR-11: the research handed whole to the dev agent, with its proposals as that left them.
  developed(id: string, fields: Pick<Question, "proposals" | "developedAt">): Promise<void>;
  // `ticket` BR-16: the answered questions, and the failed bug researches (their ticket made from the text), whose research
  // is one of these sessions.
  listAnswered(sessionIds: string[]): Promise<Question[]>;
  // `ticket` BR-16: the last turn of its research read for a ticket update, and its answer with what that update did.
  followed(id: string, fields: Partial<Pick<Question, "sentFromRunId" | "answer">>): Promise<void>;
  // `researcher` BR-05: the answered questions with proposals.
  listWithProposals(): Promise<Pick<Question, "id" | "projectId" | "agentSessionId" | "proposals">[]>;
  remove(id: string): Promise<void>;
  // The session ids of the old headless runs, kept out of the sessions outside selo (`session` BR-12).
  runSessionIds(): Promise<Set<string>>;
  // At start-up: an old headless run cut by Selo Ops stopping (`question` BR-04); the researcher's go on.
  interruptRunning(at: Date): Promise<void>;
  // stats FR-03: the answered questions that kept their tokens.
  listWithTokens(): Promise<QuestionTokens[]>;
}

export type QuestionTokens = Pick<Question, "projectId" | "model" | "askedAt"> & {
  tokens: { input: number; cacheRead: number; cacheWrite: number; output: number };
};

export function createQuestionRepository(db: Database): QuestionRepository {
  return {
    list: (projectId, scope) =>
      db
        .select()
        .from(questions)
        .where(
          and(
            eq(questions.projectId, projectId),
            // `researcher` BR-07: a bug research is no question of the project.
            ne(questions.targetKind, "session"),
            "path" in scope ? eq(questions.path, scope.path) : scope.kind === "all" ? undefined : and(isNull(questions.path), eq(questions.targetKind, scope.kind)),
          ),
        )
        .orderBy(desc(questions.askedAt)),
    find: async (id) => (await db.select().from(questions).where(eq(questions.id, id)))[0],
    insert: async (question) => {
      await db.insert(questions).values(question);
    },
    listRunning: () => db.select().from(questions).where(and(eq(questions.state, "running"), isNotNull(questions.agentSessionId))),
    listQueued: () => db.select().from(questions).where(eq(questions.state, "queued")).orderBy(asc(questions.askedAt)),
    agentSessionIds: async () =>
      new Set((await db.select({ id: questions.agentSessionId }).from(questions).where(isNotNull(questions.agentSessionId))).flatMap((r) => (r.id === null ? [] : [r.id]))),
    successions: async () =>
      new Map(
        (await db.select({ id: questions.agentSessionId, follows: questions.followsSessionId }).from(questions).where(and(isNotNull(questions.agentSessionId), isNotNull(questions.followsSessionId)))).flatMap((r) =>
          r.id === null || r.follows === null ? [] : [[r.id, r.follows] as const],
        ),
      ),
    answeredBySession: async () => {
      const rows = await db
        .select({ id: questions.id, sessionId: questions.agentSessionId, developedAt: questions.developedAt })
        .from(questions)
        .where(and(eq(questions.state, "answered"), isNotNull(questions.agentSessionId), ne(questions.targetKind, "session")))
        .orderBy(asc(questions.askedAt));
      // Oldest first: each session ends on its newest answered question.
      return new Map(rows.map((r) => [r.sessionId ?? "", { id: r.id, developedAt: r.developedAt }]));
    },
    newestIn: async (sessionId) =>
      (
        await db
          .select({ id: questions.id })
          .from(questions)
          .where(and(eq(questions.agentSessionId, sessionId), ne(questions.targetKind, "session")))
          .orderBy(desc(questions.askedAt))
          .limit(1)
      )[0]?.id,
    start: async (id, sent) => {
      await db
        .update(questions)
        .set({ ...sent, state: "running" })
        .where(and(eq(questions.id, id), eq(questions.state, "queued")));
    },
    finish: async (id, outcome) => {
      const [row] = await db.select({ state: questions.state }).from(questions).where(eq(questions.id, id));
      if (row?.state !== "queued" && row?.state !== "running") return;
      await db.update(questions).set(outcome).where(eq(questions.id, id));
    },
    setProposals: async (id, proposals) => {
      await db.update(questions).set({ proposals }).where(eq(questions.id, id));
    },
    developed: async (id, fields) => {
      await db.update(questions).set(fields).where(eq(questions.id, id));
    },
    listAnswered: async (sessionIds) =>
      sessionIds.length === 0 ? [] : db.select().from(questions).where(and(or(eq(questions.state, "answered"), and(eq(questions.targetKind, "session"), eq(questions.state, "failed"))), inArray(questions.agentSessionId, sessionIds))),
    followed: async (id, fields) => {
      await db.update(questions).set(fields).where(eq(questions.id, id));
    },
    listWithProposals: () => db.select({ id: questions.id, projectId: questions.projectId, agentSessionId: questions.agentSessionId, proposals: questions.proposals }).from(questions).where(eq(questions.state, "answered")),
    remove: async (id) => {
      await db.delete(questions).where(eq(questions.id, id));
    },
    runSessionIds: async () =>
      new Set((await db.select({ id: questions.runSessionId }).from(questions).where(isNotNull(questions.runSessionId))).flatMap((r) => (r.id === null ? [] : [r.id]))),
    interruptRunning: async (at) => {
      await db
        .update(questions)
        .set({ state: "failed", error: "interrupted", answeredAt: at })
        .where(and(eq(questions.state, "running"), isNull(questions.agentSessionId)));
    },
    listWithTokens: async () => {
      const rows = await db
        .select({
          projectId: questions.projectId,
          model: questions.model,
          askedAt: questions.askedAt,
          input: questions.inputTokens,
          cacheRead: questions.cacheReadTokens,
          cacheWrite: questions.cacheWriteTokens,
          output: questions.outputTokens,
        })
        .from(questions)
        .where(and(eq(questions.state, "answered"), isNotNull(questions.inputTokens), isNotNull(questions.cacheReadTokens), isNotNull(questions.cacheWriteTokens), isNotNull(questions.outputTokens)));
      return rows.map(({ projectId, model, askedAt, input, cacheRead, cacheWrite, output }) => ({
        projectId,
        model,
        askedAt,
        tokens: { input: input ?? 0, cacheRead: cacheRead ?? 0, cacheWrite: cacheWrite ?? 0, output: output ?? 0 },
      }));
    },
  };
}

import { boolean, integer, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import type { Proposal } from "./questions.schema.js";

// A question asked of a project and its answer: Selo Ops' own data, kept until the person deletes it (`question` BR-06).
export const questions = pgTable("questions", {
  id: text().primaryKey(),
  projectId: text().notNull(),
  // `blueprint`, `sheet`, `specs` for all the specs or `project` for the whole project (then `path` is null).
  targetKind: text().notNull(),
  path: text(),
  // `explain`; null for a free text.
  preset: text(),
  text: text(),
  // `queued`, `running`, `answered` or `failed` (`question` BR-04).
  state: text().notNull(),
  answer: text(),
  // `interrupted`, `timeout`, `missing-binary`, `run-failed`, `agent-stopped`, `agent-failed`, `folder-not-trusted` or `malformed`.
  error: text(),
  errorDetail: text(),
  model: text(),
  durationMs: integer(),
  // The run's tokens by kind, all its models together (`question` BR-04); null for an answer kept without them.
  inputTokens: integer(),
  cacheReadTokens: integer(),
  cacheWriteTokens: integer(),
  outputTokens: integer(),
  // The Claude Code session id of an old headless run, given by Selo Ops: never listed as a session (`session` BR-12);
  // null for a question the researcher answers.
  runSessionId: text(),
  // `researcher` BR-02: the researcher's session the question was sent to, the run it was at before (its reply is the
  // next run's), and when its turn started; null while queued. Once answered, `sentFromRunId` is the last run whose reply
  // was read for a ticket update (`ticket` BR-16).
  agentSessionId: text(),
  sentFromRunId: text(),
  startedAt: timestamp({ withTimezone: true }),
  // `researcher` BR-06: a research, answered by its own sub-session of the researcher (`agentSessionId`), never queued.
  isResearch: boolean().notNull().default(false),
  // `ticket` BR-10: the earlier research session of its ticket this one follows, gone when it was started; null otherwise.
  followsSessionId: text(),
  // `researcher` BR-04: the proposals of its answer, each with the person's « Oui » or « Non ».
  proposals: jsonb().$type<Proposal[]>().notNull().default([]),
  // `researcher` BR-11: when « Lancer un dev » handed the whole research to the dev agent; null until then.
  developedAt: timestamp({ withTimezone: true }),
  askedAt: timestamp({ withTimezone: true }).notNull(),
  answeredAt: timestamp({ withTimezone: true }),
});

export type Question = typeof questions.$inferSelect;

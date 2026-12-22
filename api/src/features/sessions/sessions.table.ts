import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import type { ExportGuidedReview } from "./sessions.export.js";

// Selo Ops' own data: the ops export is read-only, so an archive lives here, tied to the run it was made on.
export const sessionArchives = pgTable("session_archives", {
  sessionId: text().primaryKey(),
  runId: text().notNull(),
  archivedAt: timestamp({ withTimezone: true }).notNull(),
  // The parent whose archive archived this landing session before landings became roots (sessions-live FR-156), so that
  // its unarchive brings it back; never written since.
  archivedWith: text(),
});

export type SessionArchive = typeof sessionArchives.$inferSelect;

// What Claude Code's status file gives a session of the export, kept once seen since the file goes with the process
// (`session` BR-11, BR-25): its origin, its background job id, its Remote Control session and the desktop app's session.
// A session Selo Ops launched is recorded from its launch (`session` BR-24).
export const sessionLinks = pgTable("session_links", {
  sessionId: text().primaryKey(),
  // `cli` for a background session, `app` for one the desktop app started, null for a terminal session.
  origin: text({ enum: ["cli", "app"] }),
  jobId: text(),
  bridgeSessionId: text(),
  desktopSessionId: text(),
});

export type SessionLink = typeof sessionLinks.$inferSelect;

// Selo Ops' own stop of a CLI session (`session` BR-26), tied to the run it was made on, as an archive.
export const sessionStops = pgTable("session_stops", {
  sessionId: text().primaryKey(),
  runId: text().notNull(),
  stoppedAt: timestamp({ withTimezone: true }).notNull(),
  // `session` BR-42: a reply's own stop (BR-29), not one the person made; rows from before it read as the person's.
  isBeforeReply: boolean().notNull().default(false),
  // `session` BR-26: why Selo Ops stopped it, "landing" for its landing's stop, "turn" for the cut of its turn (BR-102); null for the person's, and for rows from before.
  reason: text(),
});

export type SessionStop = typeof sessionStops.$inferSelect;

// A short note the person keeps on a session, whatever its run (`session` BR-21).
export const sessionNotes = pgTable("session_notes", {
  sessionId: text().primaryKey(),
  text: text().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull(),
});

export type SessionNote = typeof sessionNotes.$inferSelect;

// The name the person gives a session, whatever its run (`session` BR-37); never written to Claude Code.
export const sessionNames = pgTable("session_names", {
  sessionId: text().primaryKey(),
  name: text().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull(),
});

export type SessionName = typeof sessionNames.$inferSelect;

// A session Selo Ops launched, kept until the export sees it, so that a session stuck before its first hook still shows
// (`session` BR-35, BR-36).
export const sessionLaunches = pgTable("session_launches", {
  sessionId: text().primaryKey(),
  jobId: text().notNull(),
  folder: text().notNull(),
  request: text().notNull(),
  launchedAt: timestamp({ withTimezone: true }).notNull(),
});

export type SessionLaunch = typeof sessionLaunches.$inferSelect;

// An « Action suivante » Selo Ops launched from a session's run, in that session (`here`) or a new one (`new`)
// (sessions-live FR-89); only the current run's rows are read, older ones stay.
export const sessionNextLaunches = pgTable(
  "session_next_launches",
  {
    sessionId: text().notNull(),
    runId: text().notNull(),
    command: text().notNull(),
    place: text({ enum: ["here", "new"] }).notNull(),
    launchedAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.runId, t.command] })],
);

export type SessionNextLaunch = typeof sessionNextLaunches.$inferSelect;

// The session that started another one through Selo Ops' launch (`session` BR-38), recorded at the launch and kept for
// good: `next` from an « Action suivante » in a new session, `named` when the launch named its parent (BR-40), `embedded`
// for the free session whose exchange an orchestrator's launch carried (BR-43).
export const sessionParents = pgTable("session_parents", {
  sessionId: text().primaryKey(),
  parentId: text().notNull(),
  how: text({ enum: ["next", "named", "embedded"] }).notNull(),
  linkedAt: timestamp({ withTimezone: true }).notNull(),
});

export type SessionParent = typeof sessionParents.$inferSelect;

// A session Selo Ops launched as an orchestrator (`session` BR-41), recorded at the launch once Claude Code names its id
// and kept for good: its children's states are sent to it (BR-42). `request`: the request its launch gave, its row's request
// (BR-10); null when recorded before Selo Ops kept it.
export const sessionOrchestrators = pgTable("session_orchestrators", {
  sessionId: text().primaryKey(),
  request: text(),
  launchedAt: timestamp({ withTimezone: true }).notNull(),
});

export type SessionOrchestrator = typeof sessionOrchestrators.$inferSelect;

// A session Selo Ops launched as the landing of a worktree's work (`session` BR-47), recorded at the launch once Claude
// Code names its id and kept for good, through the removal of the worktree and of the entry: the entry's worktree, folder
// and commit, and the session landed, null until the export shows it; a release train (BR-56) one row per entry.
export const sessionLandings = pgTable("session_landings", {
  sessionId: text().notNull(),
  worktree: text().notNull(),
  worktreePath: text().notNull(),
  sha: text().notNull(),
  landedSessionId: text(),
  // The session that developed the work, found at the launch: the landing's parent on the list, its launcher's link
  // (`session_parents`) still routing its events (BR-41); null when none was found or recorded before.
  developingSessionId: text(),
  // The entry's changelog entry, as landing.mjs wrote it, to find the version the landing gave (sessions-live FR-105).
  changelog: text(),
  // The entry's commit subject, the landing commit's too, so that a worktree reads merged once its entry is gone
  // (sessions-live FR-156); null for a landing recorded before.
  subject: text(),
  linkedAt: timestamp({ withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.sessionId, t.worktreePath] })]);

export type SessionLanding = typeof sessionLandings.$inferSelect;

// The person's reading of a guided review's file (`session` BR-97 to BR-99), last validated or commented; the rows of a session go
// once its review is over or the session archived.
export const sessionFileReadings = pgTable(
  "session_file_readings",
  {
    sessionId: text().notNull(),
    path: text().notNull(),
    // The content the person read, as the page showed it or as their edits left it; null when it has none to show.
    hash: text().notNull(),
    content: text(),
    isValidated: boolean().notNull().default(false),
    // Kept through the later rounds, so that « Terminer la relecture » names every file the person edited.
    isEdited: boolean().notNull().default(false),
    comment: text(),
    // The pending edits the comment carries, as a diff against `hash`.
    commentEdits: text(),
    // Null while the comment waits.
    commentSentAt: timestamp({ withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.path] })],
);

export type SessionFileReading = typeof sessionFileReadings.$inferSelect;

// Why a launched review's list could not be prepared (`session` BR-110), or a ready one no longer holds (`merged`: merged by
// hand meanwhile, `worktree_gone`); the page gives the words.
export const LAUNCHED_FAILURES = ["timeout", "claude_not_found", "run_failed", "git_failed", "worktree_gone", "gone", "nothing_to_read", "merged"] as const;
export type LaunchedFailure = (typeof LAUNCHED_FAILURES)[number];

// `session` BR-111: the last sending of a launched review's corrections, recorded before it goes.
export interface CorrectionsAttempt {
  at: string;
  // Whether the session took them is not known yet: on their way, or no answer came in time.
  isPending: boolean;
  // The list file their prompt names.
  file: string;
  // The files whose comments they carry; null when the comments not sent are dropped.
  comments: string[] | null;
  // A merged work's: the list's files in its new worktree as Selo Ops left them.
  hashes: Record<string, string>;
}

// A guided review Selo Ops launched on a finished session (`session` BR-110): its key refuses a second one.
export const sessionLaunchedReviews = pgTable("session_launched_reviews", {
  sessionId: text().primaryKey(),
  // The run it was launched on.
  runId: text().notNull(),
  // `sent`: the corrections reached a session (BR-111), the reviewed one, or for a merged work the one of `followUpId`.
  state: text({ enum: ["preparing", "ready", "sent", "failed"] }).notNull(),
  // `failed` only: why, and the failure's own words when it gave some.
  failure: text({ enum: LAUNCHED_FAILURES }),
  detail: text(),
  fileCount: integer().notNull(),
  // The review's list once ready, its paths from the checkout's root, as a session's own list file gives it.
  list: jsonb().$type<ExportGuidedReview["list"]>(),
  // The base branch's commit a merged work is read at; null for a work not merged, read on disk, or not known yet.
  commitRead: text(),
  // The checkout the list's paths start from: the work's own, read and written on disk, or the base one once merged.
  root: text(),
  // A merged work's worktree made for its corrections (BR-111), kept through a failed launch so that the next one takes it.
  worktree: text(),
  // `sent` only: when, and the session started for a merged work's corrections, null when its id was not known.
  sentAt: timestamp({ withTimezone: true }),
  followUpId: text(),
  attempt: jsonb().$type<CorrectionsAttempt>(),
  // The archive the launch lifted, put back once the review ends; null when the session was not archived.
  archivedAt: timestamp({ withTimezone: true }),
  launchedAt: timestamp({ withTimezone: true }).notNull(),
});

export type SessionLaunchedReview = typeof sessionLaunchedReviews.$inferSelect;

// The person's consultation of a child session's « Job done » (`session` BR-40), tied to the run it was made on.
export const sessionConsultations = pgTable("session_consultations", {
  sessionId: text().primaryKey(),
  runId: text().notNull(),
  consultedAt: timestamp({ withTimezone: true }).notNull(),
});

export type SessionConsultation = typeof sessionConsultations.$inferSelect;

// « Passer par la file de test » (`ticket` BR-31) of a session with no ticket to hold its choice, an orchestrator's child
// included; no row follows the project's setting.
export const sessionTestChoices = pgTable("session_test_choices", {
  sessionId: text().primaryKey(),
  isTested: boolean().notNull(),
});

export type SessionTestChoice = typeof sessionTestChoices.$inferSelect;

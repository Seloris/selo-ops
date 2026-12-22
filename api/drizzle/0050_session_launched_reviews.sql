CREATE TABLE "session_launched_reviews" (
	"session_id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"state" text NOT NULL,
	"failure" text,
	"detail" text,
	"file_count" integer NOT NULL,
	"list" jsonb,
	"commit_read" text,
	"root" text,
	"worktree" text,
	"sent_at" timestamp with time zone,
	"follow_up_id" text,
	"attempt" jsonb,
	"archived_at" timestamp with time zone,
	"launched_at" timestamp with time zone NOT NULL
);

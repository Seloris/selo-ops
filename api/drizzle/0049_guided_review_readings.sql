CREATE TABLE "session_file_readings" (
	"session_id" text NOT NULL,
	"path" text NOT NULL,
	"hash" text NOT NULL,
	"content" text,
	"is_validated" boolean DEFAULT false NOT NULL,
	"is_edited" boolean DEFAULT false NOT NULL,
	"comment" text,
	"comment_edits" text,
	"comment_sent_at" timestamp with time zone,
	CONSTRAINT "session_file_readings_session_id_path_pk" PRIMARY KEY("session_id","path")
);--> statement-breakpoint
-- `session` BR-96: « Dev pas à pas » is gone, the versions kept of its files go with it.
DELETE FROM "app_settings" WHERE "key" = 'stepVersions';

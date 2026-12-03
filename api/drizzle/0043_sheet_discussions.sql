CREATE TABLE "sheet_discussions" (
	"id" text PRIMARY KEY NOT NULL,
	"sheet_session_id" text NOT NULL,
	"is_main" boolean NOT NULL,
	"session_id" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"read_offset" integer DEFAULT 0 NOT NULL,
	"messages" jsonb NOT NULL,
	"conclusions" jsonb NOT NULL,
	"unreadable" jsonb NOT NULL,
	"told" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sheet_points" ADD COLUMN "discussion_id" text;
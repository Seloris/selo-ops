CREATE TABLE "session_links" (
	"session_id" text PRIMARY KEY NOT NULL,
	"origin" text,
	"job_id" text,
	"bridge_session_id" text,
	"desktop_session_id" text
);
--> statement-breakpoint
CREATE TABLE "session_stops" (
	"session_id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"stopped_at" timestamp with time zone NOT NULL
);

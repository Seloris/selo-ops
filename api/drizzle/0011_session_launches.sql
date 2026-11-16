CREATE TABLE "session_launches" (
	"session_id" text PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"folder" text NOT NULL,
	"request" text NOT NULL,
	"launched_at" timestamp with time zone NOT NULL
);

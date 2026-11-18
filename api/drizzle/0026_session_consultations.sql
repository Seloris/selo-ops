CREATE TABLE "session_consultations" (
	"session_id" text PRIMARY KEY NOT NULL,
	"run_id" text NOT NULL,
	"consulted_at" timestamp with time zone NOT NULL
);

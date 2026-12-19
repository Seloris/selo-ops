CREATE TABLE "session_steps" (
	"session_id" text PRIMARY KEY NOT NULL,
	"step" text NOT NULL,
	"returns" integer NOT NULL,
	"run_id" text,
	"since" timestamp with time zone NOT NULL
);

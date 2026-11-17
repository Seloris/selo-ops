CREATE TABLE "session_next_launches" (
	"session_id" text NOT NULL,
	"run_id" text NOT NULL,
	"command" text NOT NULL,
	"place" text NOT NULL,
	"launched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "session_next_launches_session_id_run_id_command_pk" PRIMARY KEY("session_id","run_id","command")
);

CREATE TABLE "qa_handoffs" (
	"session_id" text NOT NULL,
	"check_index" integer NOT NULL,
	"handed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "qa_handoffs_session_id_check_index_pk" PRIMARY KEY("session_id","check_index")
);
--> statement-breakpoint
CREATE TABLE "qa_runs" (
	"session_id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"mode" text NOT NULL,
	"request" text,
	"launched_at" timestamp with time zone NOT NULL
);

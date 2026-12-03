CREATE TABLE "question_sheets" (
	"session_id" text PRIMARY KEY NOT NULL,
	"id" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"prepared_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"is_with_sub_sessions" boolean DEFAULT false NOT NULL,
	"request" jsonb,
	"unreadable" jsonb,
	"read_offset" integer DEFAULT 0 NOT NULL,
	"last_send" jsonb
);
--> statement-breakpoint
CREATE TABLE "sheet_points" (
	"session_id" text NOT NULL,
	"number" text NOT NULL,
	"position" integer NOT NULL,
	"presence" text NOT NULL,
	"title" text NOT NULL,
	"context" text NOT NULL,
	"proposal" text,
	"source_session_id" text,
	"source_session_name" text,
	"previous" jsonb,
	"is_new" boolean NOT NULL,
	"text" text NOT NULL,
	"is_agreed" boolean NOT NULL,
	"is_reopened" boolean NOT NULL,
	"sent" jsonb,
	"pending" jsonb NOT NULL,
	CONSTRAINT "sheet_points_session_id_number_pk" PRIMARY KEY("session_id","number")
);

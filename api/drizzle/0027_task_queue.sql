CREATE TABLE "queue_parallelism" (
	"project_id" text PRIMARY KEY NOT NULL,
	"parallelism" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "queue_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"request" text NOT NULL,
	"origin" text NOT NULL,
	"origin_key" text,
	"started_at" timestamp with time zone,
	"session_id" text,
	"error" text,
	"created_at" timestamp with time zone NOT NULL
);

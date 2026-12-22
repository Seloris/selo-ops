CREATE TABLE "session_test_choices" (
	"session_id" text PRIMARY KEY NOT NULL,
	"is_tested" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_abandoned_migrations" (
	"project_id" text NOT NULL,
	"branch" text NOT NULL,
	"worktree" text NOT NULL,
	"migrations" jsonb NOT NULL,
	"abandoned_at" timestamp with time zone NOT NULL,
	CONSTRAINT "project_abandoned_migrations_project_id_branch_pk" PRIMARY KEY("project_id","branch")
);
--> statement-breakpoint
CREATE TABLE "project_test_branches" (
	"project_id" text NOT NULL,
	"branch" text NOT NULL,
	"state" text,
	"since" timestamp with time zone NOT NULL,
	"passes" integer DEFAULT 0 NOT NULL,
	"is_tested" boolean,
	"is_merge_asked" boolean DEFAULT false NOT NULL,
	"session_id" text,
	"conflicts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"failure" jsonb,
	"problem" text,
	CONSTRAINT "project_test_branches_project_id_branch_pk" PRIMARY KEY("project_id","branch")
);

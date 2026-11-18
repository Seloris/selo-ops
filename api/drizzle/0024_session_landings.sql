CREATE TABLE "session_landings" (
	"session_id" text PRIMARY KEY NOT NULL,
	"worktree" text NOT NULL,
	"worktree_path" text NOT NULL,
	"sha" text NOT NULL,
	"landed_session_id" text,
	"linked_at" timestamp with time zone NOT NULL
);

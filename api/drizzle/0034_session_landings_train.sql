ALTER TABLE "session_landings" DROP CONSTRAINT "session_landings_pkey";--> statement-breakpoint
ALTER TABLE "session_landings" ADD CONSTRAINT "session_landings_session_id_worktree_path_pk" PRIMARY KEY("session_id","worktree_path");

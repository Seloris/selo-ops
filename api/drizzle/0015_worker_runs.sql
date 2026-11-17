CREATE TABLE "worker_runs" (
	"session_id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
-- `worker` BR-10: the runs started before this table, named by BR-09, and the worker's current session.
INSERT INTO "worker_runs" ("session_id", "started_at") SELECT "session_id", "updated_at" FROM "session_names" WHERE "name" = 'Worker Vérificateur' ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "worker_runs" ("session_id", "started_at") SELECT "value"->>'sessionId', now() FROM "app_settings" WHERE "key" = 'worker' AND "value"->>'sessionId' IS NOT NULL ON CONFLICT DO NOTHING;

-- `worker` BR-10: the runs started before the worker_runs table, named by BR-09, and the worker's current session.
INSERT INTO "worker_runs" ("session_id", "started_at") SELECT "session_id", "updated_at" FROM "session_names" WHERE "name" = 'Worker Vérificateur' ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "worker_runs" ("session_id", "started_at") SELECT "value"->>'sessionId', now() FROM "app_settings" WHERE "key" = 'worker' AND "value"->>'sessionId' IS NOT NULL ON CONFLICT DO NOTHING;

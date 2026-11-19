ALTER TABLE "queue_tasks" ADD COLUMN "launch" jsonb;--> statement-breakpoint
ALTER TABLE "queue_tasks" ADD COLUMN "launcher" text DEFAULT 'person';
ALTER TABLE "questions" ALTER COLUMN "run_session_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "agent_session_id" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "sent_from_run_id" text;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "questions" ADD COLUMN "proposals" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "qa_runs" ADD COLUMN "agent_session_id" text;--> statement-breakpoint
ALTER TABLE "qa_runs" ADD COLUMN "sent_from_run_id" text;--> statement-breakpoint
ALTER TABLE "qa_runs" ADD COLUMN "outcome" text;--> statement-breakpoint
ALTER TABLE "qa_runs" ADD COLUMN "is_malformed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "qa_runs" ADD COLUMN "report" jsonb;
CREATE TABLE "session_parents" (
	"session_id" text PRIMARY KEY NOT NULL,
	"parent_id" text NOT NULL,
	"how" text NOT NULL,
	"linked_at" timestamp with time zone NOT NULL
);

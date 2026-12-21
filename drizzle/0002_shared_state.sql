CREATE TABLE "lumen"."leases" (
	"key" text PRIMARY KEY NOT NULL,
	"holder" text NOT NULL,
	"until" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lumen"."limits" (
	"key" text PRIMARY KEY NOT NULL,
	"times" bigint[] NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lumen"."boards" ADD COLUMN "turn_done" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Hand-added: every turn a board had before this is over.
UPDATE "lumen"."boards" SET "turn_done" = "turns";--> statement-breakpoint
ALTER TABLE "lumen"."boards" ADD COLUMN "selection" json;--> statement-breakpoint
ALTER TABLE "lumen"."courses" ADD COLUMN "busy_at" bigint;--> statement-breakpoint
ALTER TABLE "lumen"."nodes" ADD COLUMN "updated_at" bigint;--> statement-breakpoint
-- Hand-added: a course twice in one collection keeps its first row.
DELETE FROM "lumen"."shelf" a USING "lumen"."shelf" b
  WHERE a."user_id" IS NOT DISTINCT FROM b."user_id" AND a."course_id" = b."course_id" AND a."id" > b."id";--> statement-breakpoint
ALTER TABLE "lumen"."shelf" ADD CONSTRAINT "shelf_once" UNIQUE NULLS NOT DISTINCT("user_id","course_id");

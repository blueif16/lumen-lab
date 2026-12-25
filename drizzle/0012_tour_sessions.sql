ALTER TABLE "lumen"."sessions" ADD COLUMN "tour" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Hand-added: the tour's sessions from before this mark. Each got its board (lib/tour/board.ts) right after it was made, so that tells them.
UPDATE "lumen"."sessions" s SET "tour" = true FROM "lumen"."boards" b
WHERE b."session_id" = s."id" AND b."title" = 'Inside the heart' AND b."created_at" - s."created_at" < 300000;

ALTER TABLE "lumen"."users" ADD COLUMN "check_run" text;--> statement-breakpoint
ALTER TABLE "lumen"."users" ADD COLUMN "before_mark" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Hand-added: everyone already here came before the checks marked their guests, so whether a check made them isn't known.
UPDATE "lumen"."users" SET "before_mark" = true;

ALTER TABLE "lumen"."users" ADD COLUMN "google_sub" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_google_sub" ON "lumen"."users" USING btree ("google_sub");
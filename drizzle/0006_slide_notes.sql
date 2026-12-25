CREATE TABLE "lumen"."prepared_lessons" (
	"slide_id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"version" integer NOT NULL,
	"targets" json NOT NULL,
	"steps" json,
	"checked_at" bigint,
	"problems" json DEFAULT '[]'::json NOT NULL,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lumen"."slide_notes" (
	"slide_id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"version" integer NOT NULL,
	"notes" json,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "prepared_lessons_course" ON "lumen"."prepared_lessons" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "slide_notes_course" ON "lumen"."slide_notes" USING btree ("course_id");
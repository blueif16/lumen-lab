CREATE TABLE "lumen"."passages" (
	"course_id" text NOT NULL,
	"n" integer NOT NULL,
	"page" integer,
	"page_end" integer,
	"section" text DEFAULT '' NOT NULL,
	"level" integer,
	"text" text NOT NULL,
	"kind" text DEFAULT 'text' NOT NULL,
	"language" text NOT NULL,
	"words" "tsvector" NOT NULL,
	CONSTRAINT "passages_course_id_n_pk" PRIMARY KEY("course_id","n")
);

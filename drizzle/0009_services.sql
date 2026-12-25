CREATE TABLE "lumen"."services" (
	"name" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"since" bigint NOT NULL,
	"last_worked" bigint,
	"last_failed" bigint,
	"status" integer
);

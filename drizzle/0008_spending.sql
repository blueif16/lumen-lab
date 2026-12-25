CREATE TABLE "lumen"."spending" (
	"key" text NOT NULL,
	"starts" bigint NOT NULL,
	"until" bigint NOT NULL,
	"amount" bigint NOT NULL,
	CONSTRAINT "spending_key_starts_pk" PRIMARY KEY("key","starts")
);
--> statement-breakpoint
CREATE INDEX "spending_until" ON "lumen"."spending" USING btree ("until");
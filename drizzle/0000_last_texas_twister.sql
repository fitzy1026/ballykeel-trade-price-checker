CREATE TYPE "public"."price_level" AS ENUM('bronze', 'silver', 'gold');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('staff', 'garage');--> statement-breakpoint
CREATE TYPE "public"."version_status" AS ENUM('pending', 'live', 'replaced', 'undone');--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "role" NOT NULL,
	"name" text NOT NULL,
	"price_level" "price_level",
	CONSTRAINT "accounts_email_unique" UNIQUE("email"),
	CONSTRAINT "garage_has_level" CHECK (("accounts"."role" = 'garage') = ("accounts"."price_level" is not null))
);
--> statement-breakpoint
CREATE TABLE "parts" (
	"version_id" integer NOT NULL,
	"part_number" text NOT NULL,
	"description" text NOT NULL,
	"list_price_cents" integer NOT NULL,
	"stock" integer NOT NULL,
	CONSTRAINT "parts_version_id_part_number_pk" PRIMARY KEY("version_id","part_number"),
	CONSTRAINT "price_positive" CHECK ("parts"."list_price_cents" > 0),
	CONSTRAINT "stock_not_negative" CHECK ("parts"."stock" >= 0)
);
--> statement-breakpoint
CREATE TABLE "price_list_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"status" "version_status" NOT NULL,
	"based_on_version_id" integer,
	"uploaded_by" integer NOT NULL,
	"file_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"summary" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "parts" ADD CONSTRAINT "parts_version_id_price_list_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."price_list_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_list_versions" ADD CONSTRAINT "price_list_versions_based_on_version_id_price_list_versions_id_fk" FOREIGN KEY ("based_on_version_id") REFERENCES "public"."price_list_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_list_versions" ADD CONSTRAINT "price_list_versions_uploaded_by_accounts_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_live_version" ON "price_list_versions" USING btree ("status") WHERE "price_list_versions"."status" = 'live';
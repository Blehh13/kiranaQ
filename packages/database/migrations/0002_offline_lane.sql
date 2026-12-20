CREATE TABLE "offline_entries" (
	"lane_id" uuid NOT NULL,
	"log_id" text NOT NULL,
	"idx" integer NOT NULL,
	"term" integer NOT NULL,
	"entry_id" uuid NOT NULL,
	"entry" jsonb NOT NULL,
	"uploaded_by" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "offline_entries_lane_id_log_id_idx_pk" PRIMARY KEY("lane_id","log_id","idx")
);
--> statement-breakpoint
CREATE TABLE "offline_parts" (
	"order_id" uuid PRIMARY KEY NOT NULL,
	"lane_id" uuid NOT NULL,
	"door" jsonb,
	"proof" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "offline_entries" ADD CONSTRAINT "offline_entries_lane_id_lanes_id_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."lanes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_entries" ADD CONSTRAINT "offline_entries_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offline_parts" ADD CONSTRAINT "offline_parts_lane_id_lanes_id_fk" FOREIGN KEY ("lane_id") REFERENCES "public"."lanes"("id") ON DELETE cascade ON UPDATE no action;
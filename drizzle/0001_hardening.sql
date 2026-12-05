-- Remove rows that would violate the new foreign keys so the migration can be applied to existing databases.
DELETE FROM "activity" WHERE "user_id" NOT IN (SELECT "id" FROM "users");--> statement-breakpoint
UPDATE "jobs" SET "result_asset_id" = NULL WHERE "result_asset_id" IS NOT NULL AND "result_asset_id" NOT IN (SELECT "id" FROM "assets");--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_result_asset_id_assets_id_fk" FOREIGN KEY ("result_asset_id") REFERENCES "public"."assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_project_idx" ON "activity" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "drafts_project_idx" ON "drafts" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "scripts_project_idx" ON "scripts" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_expires_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "versions_draft_idx" ON "versions" USING btree ("draft_id");--> statement-breakpoint
CREATE INDEX "versions_project_idx" ON "versions" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "voiceovers_project_idx" ON "voiceovers" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "walkthroughs_project_idx" ON "walkthroughs" USING btree ("project_id");
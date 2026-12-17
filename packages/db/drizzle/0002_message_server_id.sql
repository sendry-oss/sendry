ALTER TABLE "messages" ADD COLUMN "server_message_id" text;--> statement-breakpoint
CREATE INDEX "messages_server_message_id_idx" ON "messages" USING btree ("server_message_id");
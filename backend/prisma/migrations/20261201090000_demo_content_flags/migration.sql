-- App Review demo content: flags only the review account can see past.
-- Backward-compatible: new columns default to false, so existing rows are real.
ALTER TABLE "users" ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "rooms" ADD COLUMN "is_demo" BOOLEAN NOT NULL DEFAULT false;

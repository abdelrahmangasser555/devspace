-- Mark usage rows whose units were estimated because final upstream usage was missing.
ALTER TABLE usage_records ADD COLUMN IF NOT EXISTS estimated BOOLEAN NOT NULL DEFAULT FALSE;

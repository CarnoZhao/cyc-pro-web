-- Add external_id column to workouts table
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS external_id TEXT;
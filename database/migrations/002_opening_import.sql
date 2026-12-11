ALTER TABLE import_batches
  CHANGE COLUMN products payload JSON NOT NULL,
  ADD COLUMN kind ENUM('products','opening') NOT NULL DEFAULT 'products',
  ADD COLUMN effective_date DATE;

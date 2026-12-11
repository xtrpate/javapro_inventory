CREATE TABLE IF NOT EXISTS users (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(80) NOT NULL UNIQUE,
  password_hash VARCHAR(180) NOT NULL,
  role ENUM('admin','staff') NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
  token_hash BINARY(32) PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  expires_at DATETIME NOT NULL,
  INDEX (expires_at),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS categories (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS locations (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS products (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sku VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  category_id INT UNSIGNED NOT NULL,
  description VARCHAR(500) NOT NULL DEFAULT '',
  length_mm DECIMAL(14,3),
  width_mm DECIMAL(14,3),
  height_mm DECIMAL(14,3),
  diameter_mm DECIMAL(14,3),
  thickness_mm DECIMAL(14,3),
  machinery VARCHAR(250) NOT NULL DEFAULT '',
  unit_cost DECIMAL(16,4),
  reorder_level INT UNSIGNED,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  FOREIGN KEY (category_id) REFERENCES categories(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_balances (
  product_id INT UNSIGNED NOT NULL,
  location_id INT UNSIGNED NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  has_movement BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (product_id, location_id),
  FOREIGN KEY (product_id) REFERENCES products(id),
  FOREIGN KEY (location_id) REFERENCES locations(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_movements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  kind ENUM('opening','in','out','reversal') NOT NULL,
  request_id CHAR(36) NOT NULL UNIQUE,
  request_hash CHAR(64) NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  reference VARCHAR(120) NOT NULL DEFAULT '',
  reason VARCHAR(500) NOT NULL DEFAULT '',
  effective_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reversal_of BIGINT UNSIGNED UNIQUE,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (reversal_of) REFERENCES stock_movements(id),
  INDEX (effective_at, id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS stock_movement_lines (
  movement_id BIGINT UNSIGNED NOT NULL,
  product_id INT UNSIGNED NOT NULL,
  location_id INT UNSIGNED NOT NULL,
  quantity_delta INT NOT NULL,
  PRIMARY KEY (movement_id, product_id, location_id),
  FOREIGN KEY (movement_id) REFERENCES stock_movements(id),
  FOREIGN KEY (product_id, location_id) REFERENCES stock_balances(product_id, location_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS import_batches (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  digest CHAR(64) NOT NULL UNIQUE,
  source_name VARCHAR(255) NOT NULL,
  user_id INT UNSIGNED NOT NULL,
  products JSON NOT NULL,
  committed_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB;

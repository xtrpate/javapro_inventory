CREATE TABLE `audit_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `actor_user_id` int unsigned DEFAULT NULL,
  `action` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entity_type` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `entity_id` varchar(80) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `before_json` json DEFAULT NULL,
  `after_json` json DEFAULT NULL,
  `occurred_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `ix_audit_entity` (`entity_type`,`entity_id`,`occurred_at`),
  KEY `actor_user_id` (`actor_user_id`),
  CONSTRAINT `audit_events_ibfk_1` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `categories` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `import_batch_rows` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `batch_id` int unsigned NOT NULL,
  `sheet_name` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_row_number` int unsigned NOT NULL,
  `raw_json` json NOT NULL,
  `product_id` int unsigned DEFAULT NULL,
  `location_id` int unsigned DEFAULT NULL,
  `exported_quantity` int unsigned DEFAULT NULL,
  `uploaded_quantity` int unsigned DEFAULT NULL,
  `baseline_balance_version` bigint unsigned DEFAULT NULL,
  `adjustment_quantity` bigint DEFAULT NULL,
  `validation_status` enum('pending','valid','invalid','conflict','posted','skipped') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `validation_message` text COLLATE utf8mb4_unicode_ci,
  `posted_movement_line_id` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `batch_id` (`batch_id`,`sheet_name`,`source_row_number`),
  KEY `product_id` (`product_id`),
  KEY `location_id` (`location_id`),
  KEY `posted_movement_line_id` (`posted_movement_line_id`),
  CONSTRAINT `import_batch_rows_ibfk_1` FOREIGN KEY (`batch_id`) REFERENCES `import_batches` (`id`),
  CONSTRAINT `import_batch_rows_ibfk_2` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `import_batch_rows_ibfk_3` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`),
  CONSTRAINT `import_batch_rows_ibfk_4` FOREIGN KEY (`posted_movement_line_id`) REFERENCES `stock_movement_lines` (`id`),
  CONSTRAINT `import_batch_rows_chk_1` CHECK ((`source_row_number` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `import_batches` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `digest` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_name` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` int unsigned NOT NULL,
  `payload` json NOT NULL,
  `kind` enum('products','opening','stock_in','stock_out','synchronization') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'products',
  `status` enum('previewed','approved','committed','rejected','failed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'previewed',
  `effective_date` date DEFAULT NULL,
  `approved_by_user_id` int unsigned DEFAULT NULL,
  `approved_at` datetime DEFAULT NULL,
  `committed_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `digest` (`digest`),
  KEY `user_id` (`user_id`),
  KEY `approved_by_user_id` (`approved_by_user_id`),
  CONSTRAINT `import_batches_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `import_batches_ibfk_2` FOREIGN KEY (`approved_by_user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `locations` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `material_events` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `remnant_id` bigint unsigned NOT NULL,
  `movement_id` bigint unsigned NOT NULL,
  `actor_user_id` int unsigned NOT NULL,
  `event_type` enum('created','issued','returned','consumed','disposed','transferred','replaced') COLLATE utf8mb4_unicode_ci NOT NULL,
  `from_location_id` int unsigned DEFAULT NULL,
  `to_location_id` int unsigned DEFAULT NULL,
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `occurred_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `remnant_id` (`remnant_id`,`movement_id`,`event_type`),
  KEY `ix_material_event_history` (`remnant_id`,`occurred_at`,`id`),
  KEY `movement_id` (`movement_id`),
  KEY `actor_user_id` (`actor_user_id`),
  KEY `from_location_id` (`from_location_id`),
  KEY `to_location_id` (`to_location_id`),
  CONSTRAINT `material_events_ibfk_1` FOREIGN KEY (`remnant_id`) REFERENCES `remnants` (`id`),
  CONSTRAINT `material_events_ibfk_2` FOREIGN KEY (`movement_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `material_events_ibfk_3` FOREIGN KEY (`actor_user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `material_events_ibfk_4` FOREIGN KEY (`from_location_id`) REFERENCES `locations` (`id`),
  CONSTRAINT `material_events_ibfk_5` FOREIGN KEY (`to_location_id`) REFERENCES `locations` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `material_issue_units` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `source_movement_line_id` bigint unsigned NOT NULL,
  `piece_number` int unsigned NOT NULL,
  `unit_status` enum('issued','returned_full','remnant_created','consumed','disposed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'issued',
  `specification_json` json NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `source_movement_line_id` (`source_movement_line_id`,`piece_number`),
  CONSTRAINT `material_issue_units_ibfk_1` FOREIGN KEY (`source_movement_line_id`) REFERENCES `stock_movement_lines` (`id`),
  CONSTRAINT `material_issue_units_chk_1` CHECK ((`piece_number` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `material_return_lines` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `return_id` bigint unsigned NOT NULL,
  `source_movement_line_id` bigint unsigned DEFAULT NULL,
  `source_remnant_issue_event_id` bigint unsigned DEFAULT NULL,
  `issued_unit_id` bigint unsigned DEFAULT NULL,
  `destination_location_id` int unsigned NOT NULL,
  `quantity` int unsigned NOT NULL,
  `disposition` enum('unused','remnant','unusable','consumed') COLLATE utf8mb4_unicode_ci NOT NULL,
  `condition_notes` text COLLATE utf8mb4_unicode_ci,
  PRIMARY KEY (`id`),
  UNIQUE KEY `issued_unit_id` (`issued_unit_id`),
  UNIQUE KEY `source_remnant_issue_event_id` (`source_remnant_issue_event_id`),
  KEY `return_id` (`return_id`),
  KEY `source_movement_line_id` (`source_movement_line_id`),
  KEY `destination_location_id` (`destination_location_id`),
  CONSTRAINT `fk_return_remnant_event` FOREIGN KEY (`source_remnant_issue_event_id`) REFERENCES `material_events` (`id`),
  CONSTRAINT `material_return_lines_ibfk_1` FOREIGN KEY (`return_id`) REFERENCES `material_returns` (`id`),
  CONSTRAINT `material_return_lines_ibfk_2` FOREIGN KEY (`source_movement_line_id`) REFERENCES `stock_movement_lines` (`id`),
  CONSTRAINT `material_return_lines_ibfk_3` FOREIGN KEY (`issued_unit_id`) REFERENCES `material_issue_units` (`id`),
  CONSTRAINT `material_return_lines_ibfk_4` FOREIGN KEY (`destination_location_id`) REFERENCES `locations` (`id`),
  CONSTRAINT `material_return_lines_chk_1` CHECK ((`quantity` > 0)),
  CONSTRAINT `material_return_lines_chk_2` CHECK (((`source_movement_line_id` is null) <> (`source_remnant_issue_event_id` is null))),
  CONSTRAINT `material_return_lines_chk_3` CHECK (((`issued_unit_id` is null) or ((`source_movement_line_id` is not null) and (`quantity` = 1)))),
  CONSTRAINT `material_return_lines_chk_4` CHECK (((`source_remnant_issue_event_id` is null) or (`quantity` = 1)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `material_returns` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `reference_no` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_stock_out_id` bigint unsigned NOT NULL,
  `posting_movement_id` bigint unsigned NOT NULL,
  `processed_by_user_id` int unsigned NOT NULL,
  `purpose` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `effective_at` datetime NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `reference_no` (`reference_no`),
  UNIQUE KEY `posting_movement_id` (`posting_movement_id`),
  KEY `source_stock_out_id` (`source_stock_out_id`),
  KEY `processed_by_user_id` (`processed_by_user_id`),
  CONSTRAINT `material_returns_ibfk_1` FOREIGN KEY (`source_stock_out_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `material_returns_ibfk_2` FOREIGN KEY (`posting_movement_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `material_returns_ibfk_3` FOREIGN KEY (`processed_by_user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `products` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `sku` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `name` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category_id` int unsigned NOT NULL,
  `default_location_id` int unsigned DEFAULT NULL,
  `description` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `material_form` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `material_grade` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `stock_unit` varchar(30) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pieces',
  `remnant_tracking_enabled` tinyint(1) NOT NULL DEFAULT '0',
  `length_mm` decimal(14,3) DEFAULT NULL,
  `width_mm` decimal(14,3) DEFAULT NULL,
  `height_mm` decimal(14,3) DEFAULT NULL,
  `diameter_mm` decimal(14,3) DEFAULT NULL,
  `thickness_mm` decimal(14,3) DEFAULT NULL,
  `wall_thickness_mm` decimal(14,3) DEFAULT NULL,
  `second_leg_mm` decimal(14,3) DEFAULT NULL,
  `machinery` varchar(250) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `unit_cost` decimal(16,4) DEFAULT NULL,
  `reorder_level` int unsigned DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `sku` (`sku`),
  KEY `ix_product_name` (`name`),
  KEY `category_id` (`category_id`),
  KEY `default_location_id` (`default_location_id`),
  CONSTRAINT `products_ibfk_1` FOREIGN KEY (`category_id`) REFERENCES `categories` (`id`),
  CONSTRAINT `products_ibfk_2` FOREIGN KEY (`default_location_id`) REFERENCES `locations` (`id`),
  CONSTRAINT `products_chk_1` CHECK (((`length_mm` is null) or (`length_mm` > 0))),
  CONSTRAINT `products_chk_2` CHECK (((`width_mm` is null) or (`width_mm` > 0))),
  CONSTRAINT `products_chk_3` CHECK (((`height_mm` is null) or (`height_mm` > 0))),
  CONSTRAINT `products_chk_4` CHECK (((`diameter_mm` is null) or (`diameter_mm` > 0))),
  CONSTRAINT `products_chk_5` CHECK (((`thickness_mm` is null) or (`thickness_mm` > 0))),
  CONSTRAINT `products_chk_6` CHECK (((`wall_thickness_mm` is null) or (`wall_thickness_mm` > 0))),
  CONSTRAINT `products_chk_7` CHECK (((`second_leg_mm` is null) or (`second_leg_mm` > 0))),
  CONSTRAINT `products_chk_8` CHECK (((`unit_cost` is null) or (`unit_cost` >= 0)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `reference_sequences` (
  `sequence_key` varchar(40) COLLATE utf8mb4_unicode_ci NOT NULL,
  `next_value` bigint unsigned NOT NULL,
  PRIMARY KEY (`sequence_key`),
  CONSTRAINT `reference_sequences_chk_1` CHECK ((`next_value` > 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `remnant_geometries` (
  `remnant_id` bigint unsigned NOT NULL,
  `shape` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `geometry_version` int unsigned NOT NULL DEFAULT '1',
  `length_mm` decimal(14,3) DEFAULT NULL,
  `width_mm` decimal(14,3) DEFAULT NULL,
  `thickness_mm` decimal(14,3) DEFAULT NULL,
  `usable_area_mm2` decimal(20,3) DEFAULT NULL,
  `usable_length_mm` decimal(14,3) DEFAULT NULL,
  `geometry_json` json NOT NULL,
  `geometry_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`remnant_id`),
  CONSTRAINT `remnant_geometries_ibfk_1` FOREIGN KEY (`remnant_id`) REFERENCES `remnants` (`id`),
  CONSTRAINT `remnant_geometries_chk_1` CHECK (((`length_mm` is null) or (`length_mm` > 0))),
  CONSTRAINT `remnant_geometries_chk_2` CHECK (((`width_mm` is null) or (`width_mm` > 0))),
  CONSTRAINT `remnant_geometries_chk_3` CHECK (((`thickness_mm` is null) or (`thickness_mm` > 0))),
  CONSTRAINT `remnant_geometries_chk_4` CHECK (((`usable_area_mm2` is null) or (`usable_area_mm2` > 0))),
  CONSTRAINT `remnant_geometries_chk_5` CHECK (((`usable_length_mm` is null) or (`usable_length_mm` > 0)))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `remnants` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `remnant_code` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `product_id` int unsigned NOT NULL,
  `source_return_line_id` bigint unsigned NOT NULL,
  `parent_remnant_id` bigint unsigned DEFAULT NULL,
  `location_id` int unsigned NOT NULL,
  `status` enum('available','issued','consumed','disposed','replaced_by_children') COLLATE utf8mb4_unicode_ci NOT NULL,
  `quality_condition` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `remnant_code` (`remnant_code`),
  KEY `ix_remnant_availability` (`product_id`,`status`,`location_id`),
  KEY `source_return_line_id` (`source_return_line_id`),
  KEY `parent_remnant_id` (`parent_remnant_id`),
  KEY `location_id` (`location_id`),
  CONSTRAINT `remnants_ibfk_1` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `remnants_ibfk_2` FOREIGN KEY (`source_return_line_id`) REFERENCES `material_return_lines` (`id`),
  CONSTRAINT `remnants_ibfk_3` FOREIGN KEY (`parent_remnant_id`) REFERENCES `remnants` (`id`),
  CONSTRAINT `remnants_ibfk_4` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `schema_migrations` (
  `name` varchar(150) COLLATE utf8mb4_unicode_ci NOT NULL,
  PRIMARY KEY (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sessions` (
  `token_hash` binary(32) NOT NULL,
  `user_id` int unsigned NOT NULL,
  `expires_at` datetime NOT NULL,
  PRIMARY KEY (`token_hash`),
  KEY `ix_session_expiry` (`expires_at`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `sessions_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `stock_alert_reads` (
  `alert_id` bigint unsigned NOT NULL,
  `user_id` int unsigned NOT NULL,
  `read_revision` int unsigned NOT NULL,
  `read_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`alert_id`,`user_id`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `stock_alert_reads_ibfk_1` FOREIGN KEY (`alert_id`) REFERENCES `stock_alerts` (`id`),
  CONSTRAINT `stock_alert_reads_ibfk_2` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `stock_alerts` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `product_id` int unsigned NOT NULL,
  `alert_type` enum('low_stock','out_of_stock') COLLATE utf8mb4_unicode_ci NOT NULL,
  `revision` int unsigned NOT NULL DEFAULT '1',
  `opened_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_changed_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `resolved_at` datetime DEFAULT NULL,
  `active_product_id` int unsigned GENERATED ALWAYS AS (if((`resolved_at` is null),`product_id`,NULL)) STORED,
  PRIMARY KEY (`id`),
  UNIQUE KEY `active_product_id` (`active_product_id`),
  KEY `ix_alert_history` (`product_id`,`opened_at`),
  CONSTRAINT `stock_alerts_ibfk_1` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `stock_balances` (
  `product_id` int unsigned NOT NULL,
  `location_id` int unsigned NOT NULL,
  `quantity` int unsigned NOT NULL DEFAULT '0',
  `has_movement` tinyint(1) NOT NULL DEFAULT '0',
  `version` bigint unsigned NOT NULL DEFAULT '0',
  PRIMARY KEY (`product_id`,`location_id`),
  KEY `location_id` (`location_id`),
  CONSTRAINT `stock_balances_ibfk_1` FOREIGN KEY (`product_id`) REFERENCES `products` (`id`),
  CONSTRAINT `stock_balances_ibfk_2` FOREIGN KEY (`location_id`) REFERENCES `locations` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `stock_movement_lines` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `movement_id` bigint unsigned NOT NULL,
  `product_id` int unsigned NOT NULL,
  `location_id` int unsigned NOT NULL,
  `quantity_delta` int NOT NULL,
  `stock_before` int unsigned DEFAULT NULL,
  `stock_after` int unsigned DEFAULT NULL,
  `remarks` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`movement_id`,`product_id`,`location_id`),
  UNIQUE KEY `id` (`id`),
  KEY `product_id` (`product_id`,`location_id`),
  CONSTRAINT `stock_movement_lines_ibfk_1` FOREIGN KEY (`movement_id`) REFERENCES `stock_movements` (`id`),
  CONSTRAINT `stock_movement_lines_ibfk_2` FOREIGN KEY (`product_id`, `location_id`) REFERENCES `stock_balances` (`product_id`, `location_id`),
  CONSTRAINT `stock_movement_lines_chk_1` CHECK ((((`stock_before` is null) and (`stock_after` is null)) or ((`stock_before` is not null) and (`stock_after` is not null) and ((cast(`stock_after` as signed) - cast(`stock_before` as signed)) = `quantity_delta`))))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `stock_movements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `kind` enum('opening','in','out','reversal','return','transfer','adjustment','disposal','remnant_out','remnant_return','remnant_transfer') COLLATE utf8mb4_unicode_ci NOT NULL,
  `request_id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `request_hash` char(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `transaction_code` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_id` int unsigned NOT NULL,
  `reference` varchar(120) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `external_reference` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `customer_reference` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `reason` varchar(500) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `remarks` text COLLATE utf8mb4_unicode_ci,
  `effective_at` datetime NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `reversal_of` bigint unsigned DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `request_id` (`request_id`),
  UNIQUE KEY `transaction_code` (`transaction_code`),
  UNIQUE KEY `reversal_of` (`reversal_of`),
  KEY `ix_movement_date` (`effective_at`,`id`),
  KEY `ix_movement_kind` (`kind`,`effective_at`),
  KEY `user_id` (`user_id`),
  CONSTRAINT `stock_movements_ibfk_1` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`),
  CONSTRAINT `stock_movements_ibfk_2` FOREIGN KEY (`reversal_of`) REFERENCES `stock_movements` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `users` (
  `id` int unsigned NOT NULL AUTO_INCREMENT,
  `username` varchar(80) COLLATE utf8mb4_unicode_ci NOT NULL,
  `password_hash` varchar(180) COLLATE utf8mb4_unicode_ci NOT NULL,
  `role` enum('admin','staff') COLLATE utf8mb4_unicode_ci NOT NULL,
  `display_name` varchar(160) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(254) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `avatar_path` varchar(512) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `active` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

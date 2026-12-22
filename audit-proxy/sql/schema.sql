-- skyline_audit: append-only audit trail of console actions.
-- Created by scripts/provision-db.sh with the Galera root account; the proxy itself only gets INSERT, SELECT.
-- Partitioned by month on `ts` so retention is a cheap DROP PARTITION (done by src/maintenance.js).

CREATE DATABASE IF NOT EXISTS `skyline_audit` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `skyline_audit`;

CREATE TABLE IF NOT EXISTS `audit_events` (
  `id`            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `ts`            DATETIME(3)     NOT NULL,
  `event_uid`     CHAR(36)        NOT NULL,
  `actor`         VARCHAR(32)     NOT NULL DEFAULT 'user',
  `on_behalf_of`  VARCHAR(255)    NULL,
  `user_id`       VARCHAR(64)     NULL,
  `user_name`     VARCHAR(255)    NULL,
  `project_id`    VARCHAR(64)     NULL,
  `project_name`  VARCHAR(255)    NULL,
  `roles`         VARCHAR(255)    NULL,
  `service`       VARCHAR(32)     NOT NULL,
  `method`        VARCHAR(8)      NOT NULL,
  `path`          VARCHAR(512)    NOT NULL,
  `action`        VARCHAR(160)    NOT NULL,
  `resource_type` VARCHAR(64)     NULL,
  `resource_id`   VARCHAR(255)    NULL,
  `resource_name` VARCHAR(255)    NULL,
  `request_id`    VARCHAR(64)     NULL,
  `http_status`   SMALLINT        NULL,
  `outcome`       VARCHAR(16)     NOT NULL,
  `error`         VARCHAR(512)    NULL,
  `duration_ms`   INT             NULL,
  `client_ip`     VARCHAR(64)     NULL,
  `user_agent`    VARCHAR(255)    NULL,
  `source`        VARCHAR(16)     NOT NULL DEFAULT 'api',
  `fields`        VARCHAR(1024)   NULL,
  -- request values with secrets masked (src/redact.js requestDetails), JSON
  `details`       VARCHAR(2048)   NULL,
  PRIMARY KEY (`id`, `ts`),
  KEY `idx_user` (`user_id`, `ts`),
  KEY `idx_project` (`project_id`, `ts`),
  KEY `idx_resource` (`resource_id`, `ts`),
  KEY `idx_service_action` (`service`, `action`, `ts`),
  KEY `idx_request` (`request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
PARTITION BY RANGE (TO_DAYS(`ts`)) (
  PARTITION `pmax` VALUES LESS THAN MAXVALUE
);

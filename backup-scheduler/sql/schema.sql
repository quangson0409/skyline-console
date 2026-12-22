-- backup-scheduler state for STORE=mariadb (applied by scripts/provision-db.sh; the app user cannot create tables).
-- Every table has a primary key: Galera needs one to replicate row changes.
CREATE DATABASE IF NOT EXISTS skyline_scheduler CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE skyline_scheduler;

-- one row per schedule; doc is the schedule JSON (application credential secret encrypted with SCHEDULER_SECRET)
CREATE TABLE IF NOT EXISTS schedules (
  id         VARCHAR(64) NOT NULL PRIMARY KEY,
  doc        MEDIUMTEXT  NOT NULL,
  updated_at BIGINT      NOT NULL
) ENGINE=InnoDB;

-- the last 50 runs of each schedule; doc is the run JSON with its per volume items
CREATE TABLE IF NOT EXISTS runs (
  id          VARCHAR(64) NOT NULL PRIMARY KEY,
  schedule_id VARCHAR(64) NOT NULL,
  started_at  VARCHAR(32) NOT NULL,
  doc         MEDIUMTEXT  NOT NULL,
  KEY runs_schedule (schedule_id, started_at)
) ENGINE=InnoDB;

-- leader lease: one row (name = 'scheduler'); expires_at in epoch ms
CREATE TABLE IF NOT EXISTS leases (
  name       VARCHAR(64)  NOT NULL PRIMARY KEY,
  holder     VARCHAR(128) NOT NULL,
  expires_at BIGINT       NOT NULL
) ENGINE=InnoDB;

-- seeded so that SELECT ... FOR UPDATE always locks an existing row: two instances racing on a missing row would
-- take gap locks and deadlock
INSERT IGNORE INTO leases (name, holder, expires_at) VALUES ('scheduler', '', 0);

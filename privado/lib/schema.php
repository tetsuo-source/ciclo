<?php
return <<<'CICLO_SCHEMA'
CREATE TABLE IF NOT EXISTS cp_users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(64) NOT NULL UNIQUE,
    display_name VARCHAR(120) NOT NULL DEFAULT '',
    role VARCHAR(16) NOT NULL DEFAULT 'editor',
    password_hash VARCHAR(255) NOT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_api_tokens (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    name VARCHAR(80) NOT NULL,
    token_prefix CHAR(12) NOT NULL,
    token_hash CHAR(64) NOT NULL UNIQUE,
    last_used_at DATETIME NULL,
    expires_at DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (user_id),
    FOREIGN KEY (user_id) REFERENCES cp_users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_login_limits (
    source_hash CHAR(64) PRIMARY KEY,
    attempts INT UNSIGNED NOT NULL DEFAULT 0,
    expires_at BIGINT UNSIGNED NOT NULL,
    INDEX (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_cycles (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    unit_name VARCHAR(120) NOT NULL,
    starts_on DATE NULL,
    ends_on DATE NULL,
    diagnosis TEXT NOT NULL,
    emphasis TEXT NOT NULL,
    progression TEXT NOT NULL,
    closing TEXT NOT NULL,
    closed_at DATETIME NULL,
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_phases (
    cycle_id INT UNSIGNED NOT NULL,
    phase_no TINYINT UNSIGNED NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    owner VARCHAR(120) NOT NULL DEFAULT '',
    due_on DATE NULL,
    notes TEXT NOT NULL,
    evidence VARCHAR(1000) NOT NULL DEFAULT '',
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    PRIMARY KEY (cycle_id, phase_no),
    FOREIGN KEY (cycle_id) REFERENCES cp_cycles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_activities (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    cycle_id INT UNSIGNED NOT NULL,
    title VARCHAR(160) NOT NULL,
    kind VARCHAR(12) NOT NULL,
    status VARCHAR(20) NOT NULL,
    team VARCHAR(120) NOT NULL DEFAULT '',
    adult VARCHAR(120) NOT NULL DEFAULT '',
    scheduled_on DATE NULL,
    prep_on DATE NULL,
    votes INT UNSIGNED NULL,
    decision TEXT NOT NULL,
    objective TEXT NOT NULL,
    route TEXT NOT NULL,
    resources TEXT NOT NULL,
    safety TEXT NOT NULL,
    evaluation TEXT NOT NULL,
    evidence VARCHAR(1000) NOT NULL DEFAULT '',
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    INDEX (cycle_id, scheduled_on),
    FOREIGN KEY (cycle_id) REFERENCES cp_cycles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_commitments (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    cycle_id INT UNSIGNED NOT NULL,
    scope VARCHAR(12) NOT NULL,
    number TINYINT UNSIGNED NOT NULL,
    phase_no TINYINT UNSIGNED NULL,
    domain VARCHAR(170) NOT NULL,
    title VARCHAR(160) NOT NULL,
    objective TEXT NOT NULL,
    contents TEXT NOT NULL,
    learning TEXT NOT NULL,
    improvement TEXT NOT NULL,
    commitment TEXT NOT NULL,
    period TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
    owner VARCHAR(120) NOT NULL DEFAULT '',
    due_on DATE NULL,
    notes TEXT NOT NULL,
    evidence VARCHAR(1000) NOT NULL DEFAULT '',
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    UNIQUE (cycle_id, scope, number),
    FOREIGN KEY (cycle_id) REFERENCES cp_cycles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_events (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    cycle_id INT UNSIGNED NOT NULL,
    actor VARCHAR(64) NOT NULL,
    kind VARCHAR(24) NOT NULL,
    message TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX (cycle_id, id),
    FOREIGN KEY (cycle_id) REFERENCES cp_cycles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS cp_progression (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    cycle_id INT UNSIGNED NOT NULL,
    participant_code VARCHAR(24) NOT NULL,
    area VARCHAR(100) NOT NULL,
    objective TEXT NOT NULL,
    mentor VARCHAR(120) NOT NULL DEFAULT '',
    review_on DATE NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    notes TEXT NOT NULL,
    revision INT UNSIGNED NOT NULL DEFAULT 1,
    INDEX (cycle_id, participant_code),
    FOREIGN KEY (cycle_id) REFERENCES cp_cycles(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
CICLO_SCHEMA;

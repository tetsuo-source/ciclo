-- Script opcional SOLO si ya tenías datos creados con la versión anterior (local XAMPP).
-- En instalaciones nuevas en cPanel NO necesitas ejecutar esto: el instalador crea las tablas automáticamente.

ALTER TABLE cp_users
    MODIFY COLUMN id INT UNSIGNED NOT NULL AUTO_INCREMENT,
    ADD COLUMN display_name VARCHAR(120) NOT NULL DEFAULT '' AFTER username,
    ADD COLUMN role VARCHAR(16) NOT NULL DEFAULT 'editor' AFTER display_name,
    ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1 AFTER password_hash,
    ADD COLUMN created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    ADD UNIQUE KEY uq_cp_users_username (username);

UPDATE cp_users SET role = 'admin', display_name = username WHERE id = 1;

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

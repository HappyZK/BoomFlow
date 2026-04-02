CREATE TABLE IF NOT EXISTS categories (
    id          BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(128) NOT NULL,
    parent_id   BIGINT UNSIGNED NULL,
    sort_order  INT NOT NULL DEFAULT 0,
    UNIQUE KEY uq_name_parent (name, parent_id),
    KEY idx_parent (parent_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS components (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    part_number     VARCHAR(128) NOT NULL,
    description     TEXT NOT NULL,
    category_id     BIGINT UNSIGNED NULL,
    manufacturer    VARCHAR(128) NOT NULL DEFAULT '',
    package_type    VARCHAR(64) NOT NULL DEFAULT '',
    value           VARCHAR(64) NOT NULL DEFAULT '',
    datasheet_url   VARCHAR(512) NOT NULL DEFAULT '',
    status          ENUM('active','deprecated','obsolete') NOT NULL DEFAULT 'active',
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_part_number (part_number),
    KEY idx_category (category_id),
    KEY idx_manufacturer (manufacturer),
    KEY idx_status (status),
    FULLTEXT KEY ft_search (part_number, description, manufacturer, package_type, value)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS component_files (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    component_id    BIGINT UNSIGNED NOT NULL,
    file_type       ENUM('olb','dra','pad','psm','bsm') NOT NULL,
    original_name   VARCHAR(256) NOT NULL,
    stored_path     VARCHAR(512) NOT NULL,
    file_size       BIGINT NOT NULL DEFAULT 0,
    sha256          CHAR(64) NOT NULL DEFAULT '',
    uploaded_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY idx_component (component_id),
    KEY idx_type (file_type),
    CONSTRAINT fk_cf_component FOREIGN KEY (component_id) REFERENCES components(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS component_params (
    id              BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    component_id    BIGINT UNSIGNED NOT NULL,
    param_name      VARCHAR(128) NOT NULL,
    param_value     VARCHAR(512) NOT NULL DEFAULT '',
    UNIQUE KEY uq_comp_param (component_id, param_name),
    KEY idx_component (component_id),
    CONSTRAINT fk_cp_component FOREIGN KEY (component_id) REFERENCES components(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

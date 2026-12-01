-- CSPC Feedback System - MySQL schema (idempotent: safe to run more than once)
-- Load it with:  mysql -h <host> -u <user> -p --ssl-mode=REQUIRED <dbname> < database/schema.sql
-- (The app also runs this file by itself on startup.)
-- The "sessions" table is created automatically by express-mysql-session.

CREATE TABLE IF NOT EXISTS admins (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'Admin',
  email VARCHAR(255) NULL,
  reset_token_hash VARCHAR(255) NULL,
  reset_token_expires DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admins_username (username),
  KEY idx_admins_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS feedbacks (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ticket_no VARCHAR(40) NOT NULL,
  full_name VARCHAR(150) NULL,
  email VARCHAR(255) NULL,
  student_id VARCHAR(50) NULL,
  college VARCHAR(150) NOT NULL,
  category VARCHAR(100) NOT NULL,
  feedback_type VARCHAR(30) NOT NULL DEFAULT 'Feedback',
  subject VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  rating INT NULL,
  is_anonymous TINYINT(1) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending',
  admin_notes TEXT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_feedbacks_ticket (ticket_no),
  KEY idx_feedbacks_status (status),
  KEY idx_feedbacks_category (category),
  KEY idx_feedbacks_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ---------------------------------------------------------------------
-- Student Records: the OFFICIAL list maintained by the administrator.
-- A student can only register if their Full Name, Student ID and CSPC
-- Email exactly match one of these records.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS student_records (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(150) NOT NULL,
  student_id VARCHAR(20) NOT NULL,
  cspc_email VARCHAR(255) NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'Active',
  course VARCHAR(150) NULL,
  year_level VARCHAR(30) NULL,
  section VARCHAR(30) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_student_records_sid (student_id),
  UNIQUE KEY uq_student_records_email (cspc_email),
  KEY idx_student_records_name (full_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Registered student accounts. One account per official record; the UNIQUE
-- keys below are the database-level guard against duplicate registrations.
CREATE TABLE IF NOT EXISTS students (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  record_id INT UNSIGNED NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  student_id VARCHAR(20) NOT NULL,
  cspc_email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_login_at DATETIME NULL,
  reset_token_hash VARCHAR(255) NULL,
  reset_token_expires DATETIME NULL,
  reset_attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  contact_number VARCHAR(20) NULL,
  profile_updated_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_record (record_id),
  UNIQUE KEY uq_students_sid (student_id),
  UNIQUE KEY uq_students_email (cspc_email),
  CONSTRAINT fk_students_record FOREIGN KEY (record_id) REFERENCES student_records (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Files sent with a feedback entry (stored on disk under /uploads, never in /public).
CREATE TABLE IF NOT EXISTS feedback_attachments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  feedback_id INT UNSIGNED NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(100) NOT NULL,
  mime_type VARCHAR(120) NULL,
  size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attach_stored (stored_name),
  KEY idx_attach_feedback (feedback_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

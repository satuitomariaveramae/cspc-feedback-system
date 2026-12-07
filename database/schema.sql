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
-- Student Database: the OFFICIAL list imported by the administrator.
-- A student can only register if their Student ID and Full Name match one
-- of these records. The CSPC email is optional here and is filled in when
-- the student registers.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS student_records (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(150) NOT NULL,
  student_id VARCHAR(20) NOT NULL,
  cspc_email VARCHAR(255) NULL,
  department VARCHAR(150) NULL,
  course VARCHAR(150) NULL,
  year_level VARCHAR(30) NULL,
  block VARCHAR(30) NULL,
  academic_year VARCHAR(20) NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'Active',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_student_records_sid (student_id),
  UNIQUE KEY uq_student_records_email (cspc_email),
  KEY idx_student_records_name (full_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Registered student accounts. Anyone with a valid CSPC email can register after
-- verifying it with an emailed OTP. The UNIQUE keys below are the database-level
-- guard against duplicate registrations. (record_id is no longer used.)
CREATE TABLE IF NOT EXISTS students (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  record_id INT UNSIGNED NULL,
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
  UNIQUE KEY uq_students_email (cspc_email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Files sent with a feedback entry (the bytes live in file_data; /uploads is only a temporary landing folder).
CREATE TABLE IF NOT EXISTS feedback_attachments (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  feedback_id INT UNSIGNED NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(100) NOT NULL,
  mime_type VARCHAR(120) NULL,
  size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
  file_data LONGBLOB NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_attach_stored (stored_name),
  KEY idx_attach_feedback (feedback_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Pending registrations: the details a student typed, held until the 6-digit code
-- emailed to their CSPC address is entered. The account is created only after
-- that. One pending row per email; asking for a new code replaces it.
CREATE TABLE IF NOT EXISTS student_signup_otps (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  cspc_email VARCHAR(255) NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  student_id VARCHAR(20) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  otp_hash VARCHAR(64) NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  expires_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_signup_otps_email (cspc_email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Bell notifications a student has already clicked (one row per ticket; a newer update on the ticket shows again).
CREATE TABLE IF NOT EXISTS student_notif_read (
  student_id INT UNSIGNED NOT NULL,
  feedback_id INT UNSIGNED NOT NULL,
  seen_updated_at DATETIME NOT NULL,
  PRIMARY KEY (student_id, feedback_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Admin bell notifications an administrator has already opened (one row per admin + ticket).
CREATE TABLE IF NOT EXISTS admin_notif_read (
  admin_id INT UNSIGNED NOT NULL,
  feedback_id INT UNSIGNED NOT NULL,
  read_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (admin_id, feedback_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One bell notification per status change of a ticket (Pending / In Review / Resolved / Closed). History is kept; read state is separate from the ticket status.
CREATE TABLE IF NOT EXISTS student_notifications (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id INT UNSIGNED NOT NULL,
  feedback_id INT UNSIGNED NOT NULL,
  kind VARCHAR(20) NOT NULL,
  status VARCHAR(20) NULL,
  event_at DATETIME NULL,
  is_read TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_snotif_student (student_id, created_at),
  KEY idx_snotif_feedback (feedback_id, id),
  UNIQUE KEY uq_snotif_event (feedback_id, status, event_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

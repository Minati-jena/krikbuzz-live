-- Krikbuzz Live MySQL Schema

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('fan', 'admin') NOT NULL DEFAULT 'fan',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS matches (
  id VARCHAR(64) PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  team_a VARCHAR(100) NOT NULL,
  team_b VARCHAR(100) NOT NULL,
  status ENUM('upcoming', 'live', 'completed') NOT NULL DEFAULT 'live',
  current_innings TINYINT UNSIGNED NOT NULL DEFAULT 1,
  max_overs TINYINT UNSIGNED NOT NULL DEFAULT 20,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_matches_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS innings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL,
  innings_number TINYINT UNSIGNED NOT NULL,
  batting_team VARCHAR(100) NOT NULL,
  bowling_team VARCHAR(100) NOT NULL,
  total_runs INT UNSIGNED NOT NULL DEFAULT 0,
  wickets TINYINT UNSIGNED NOT NULL DEFAULT 0,
  legal_balls INT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('in_progress', 'completed') NOT NULL DEFAULT 'in_progress',
  summary TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_innings_match_num (match_id, innings_number),
  CONSTRAINT fk_innings_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS balls (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL,
  innings TINYINT UNSIGNED NOT NULL,
  seq INT UNSIGNED NOT NULL,
  over_number INT UNSIGNED NOT NULL,
  ball_number TINYINT UNSIGNED NOT NULL,
  batter VARCHAR(120) NOT NULL,
  non_striker VARCHAR(120) NOT NULL,
  bowler VARCHAR(120) NOT NULL,
  runs TINYINT UNSIGNED NOT NULL DEFAULT 0,
  extras TINYINT UNSIGNED NOT NULL DEFAULT 0,
  extra_type ENUM('none', 'wide', 'no_ball', 'bye', 'leg_bye') NOT NULL DEFAULT 'none',
  wickets TINYINT UNSIGNED NOT NULL DEFAULT 0,
  wicket_type VARCHAR(64) NULL,
  is_legal BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_balls_match_seq (match_id, seq),
  KEY idx_balls_match_innings_over (match_id, innings, over_number),
  KEY idx_balls_match_batter (match_id, batter),
  KEY idx_balls_match_bowler (match_id, bowler),
  CONSTRAINT fk_balls_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS predictions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  innings TINYINT UNSIGNED NOT NULL,
  over_number INT UNSIGNED NOT NULL,
  bucket ENUM('0-5', '6-10', '11+') NOT NULL,
  points INT UNSIGNED NOT NULL DEFAULT 0,
  scored BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_predictions_user_over (match_id, user_id, innings, over_number),
  KEY idx_predictions_match_innings_over (match_id, innings, over_number, scored),
  CONSTRAINT fk_predictions_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  CONSTRAINT fk_predictions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prediction_scores (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  total_points INT UNSIGNED NOT NULL DEFAULT 0,
  predictions_count INT UNSIGNED NOT NULL DEFAULT 0,
  exact_matches INT UNSIGNED NOT NULL DEFAULT 0,
  adjacent_matches INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_pred_scores_match_user (match_id, user_id),
  KEY idx_pred_scores_leaderboard (match_id, total_points DESC, exact_matches DESC),
  CONSTRAINT fk_pred_scores_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  CONSTRAINT fk_pred_scores_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  message VARCHAR(500) NOT NULL,
  moderation_status ENUM('approved', 'blocked') NOT NULL DEFAULT 'approved',
  moderation_reason VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_chat_match_status_created (match_id, moderation_status, created_at),
  KEY idx_chat_user_created (user_id, created_at),
  CONSTRAINT fk_chat_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS commentary (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  match_id VARCHAR(64) NOT NULL,
  ball_seq INT UNSIGNED NOT NULL,
  text TEXT NOT NULL,
  source ENUM('ai', 'fallback') NOT NULL DEFAULT 'ai',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_commentary_match_seq (match_id, ball_seq),
  CONSTRAINT fk_commentary_match FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS admin_actions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  admin_id BIGINT UNSIGNED NOT NULL,
  match_id VARCHAR(64) NULL,
  action_type VARCHAR(100) NOT NULL,
  details JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_admin_actions_created (created_at),
  CONSTRAINT fk_admin_actions_user FOREIGN KEY (admin_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

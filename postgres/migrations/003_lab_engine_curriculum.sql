-- BugBoundaries Lab — Migration 003: Lab Engine curriculum & evidence
--
-- Extends the Lab Engine (v0.2 skeleton) into a full learning and assessment
-- system: challenge definitions with curriculum metadata, evidence submissions,
-- attempt history, scoring rules, and learning progression.
--
-- This migration is ADDITIVE and NON-DESTRUCTIVE. Existing lab_challenges,
-- lab_learners, lab_learner_progress and lab_progress data is preserved.
-- Related migration: 001 (base schema in postgres/init.sql), 002 (consolidation
-- of lab_progress / lab_learner_progress — see IMPLEMENTATION-PLAN.md).

-- ──────────────────────────────────────────────
-- Challenge curriculum metadata
-- ──────────────────────────────────────────────

ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS objective TEXT;
ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS target VARCHAR(200);
ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS level INT DEFAULT 1;
ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS evidence_requirements TEXT;
ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS remediation_guidance TEXT;
ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS retesting_requirements TEXT;
ALTER TABLE lab_challenges ADD COLUMN IF NOT EXISTS module_slug VARCHAR(100);

CREATE INDEX IF NOT EXISTS idx_lab_challenges_level ON lab_challenges(level);
CREATE INDEX IF NOT EXISTS idx_lab_challenges_module ON lab_challenges(module_slug);

-- ──────────────────────────────────────────────
-- Evidence submissions (learner-submitted proof)
-- ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS lab_evidence (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  learner_id    UUID NOT NULL REFERENCES lab_learners(id) ON DELETE CASCADE,
  challenge_id  UUID REFERENCES lab_challenges(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  description   TEXT,
  evidence_type VARCHAR(50),
  evidence_ref  TEXT,
  status        VARCHAR(50) NOT NULL DEFAULT 'pending',
  submitted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at   TIMESTAMPTZ,
  reviewed_by   UUID REFERENCES public.users(id),
  review_notes  TEXT
);

CREATE INDEX IF NOT EXISTS idx_lab_evidence_learner ON lab_evidence(learner_id);
CREATE INDEX IF NOT EXISTS idx_lab_evidence_challenge ON lab_evidence(challenge_id);
CREATE INDEX IF NOT EXISTS idx_lab_evidence_status ON lab_evidence(status);

-- ──────────────────────────────────────────────
-- Attempt history
-- ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS lab_attempts (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  learner_id    UUID NOT NULL REFERENCES lab_learners(id) ON DELETE CASCADE,
  challenge_id  UUID REFERENCES lab_challenges(id) ON DELETE CASCADE,
  evidence_ref  TEXT,
  status        VARCHAR(50) NOT NULL DEFAULT 'submitted',
  points_awarded INT DEFAULT 0,
  attempted_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lab_attempts_learner ON lab_attempts(learner_id);
CREATE INDEX IF NOT EXISTS idx_lab_attempts_challenge ON lab_attempts(challenge_id);

-- ──────────────────────────────────────────────
-- Learning modules (levels / progression)
-- ──────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS lab_modules (
  slug        VARCHAR(100) PRIMARY KEY,
  name        TEXT NOT NULL,
  level       INT NOT NULL,
  description TEXT,
  unlocks     VARCHAR(100) REFERENCES lab_modules(slug)
);

CREATE INDEX IF NOT EXISTS idx_lab_modules_level ON lab_modules(level);

-- ──────────────────────────────────────────────
-- Seed learning modules (Levels 0-5)
-- ──────────────────────────────────────────────

INSERT INTO lab_modules (slug, name, level, description, unlocks) VALUES
  ('recon-fundamentals', 'Recon & HTTP Fundamentals', 0, 'HTTP, cookies, sessions, basic reconnaissance', NULL),
  ('web-api-security', 'Web & API Security', 1, 'XSS, SQLi, IDOR/BOLA, authentication, authorization', 'recon-fundamentals'),
  ('session-identity', 'Session & Identity Boundaries', 2, 'Session management, JWT, OAuth, SSO', 'web-api-security'),
  ('ssrf-file-business', 'SSRF, File Handling & Business Logic', 3, 'SSRF, file upload, XXE, coupon races, business logic', 'session-identity'),
  ('cross-app-chains', 'Cross-Application Attack Chains', 4, 'Chained exploitation across applications and trust boundaries', 'ssrf-file-business'),
  ('reporting-remediation', 'Reporting, Remediation & Retest', 5, 'Vulnerability reporting, fix verification, regression testing', 'cross-app-chains')
ON CONFLICT (slug) DO UPDATE SET
  name = EXCLUDED.name,
  level = EXCLUDED.level,
  description = EXCLUDED.description,
  unlocks = EXCLUDED.unlocks;

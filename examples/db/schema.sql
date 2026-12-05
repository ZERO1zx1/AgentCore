-- examples/db/schema.sql

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  name TEXT,
  credit_balance TEXT NOT NULL DEFAULT '0'
);

CREATE TABLE usage_records (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  ts TEXT DEFAULT CURRENT_TIMESTAMP,
  provider TEXT,
  model TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  estimated_cost TEXT,
  actual_cost TEXT,
  cost_source TEXT,
  token_source TEXT,
  provider_request_id TEXT,
  is_estimated BOOLEAN DEFAULT TRUE
);

CREATE TABLE usage_reconciliation (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  ts TEXT DEFAULT CURRENT_TIMESTAMP,
  provider TEXT,
  model TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  estimated_cost TEXT,
  actual_cost TEXT,
  cost_source TEXT,
  token_source TEXT,
  provider_request_id TEXT,
  amount_due TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
);

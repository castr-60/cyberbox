CREATE TABLE IF NOT EXISTS cyberbox_state (
  mode text PRIMARY KEY CHECK (mode IN ('app', 'demo')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object')
);

CREATE TABLE IF NOT EXISTS cyberbox_sessions (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  token_hash text NOT NULL,
  user_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (mode, token_hash)
);

CREATE INDEX IF NOT EXISTS cyberbox_sessions_expiration
  ON cyberbox_sessions (mode, expires_at);

CREATE TABLE IF NOT EXISTS qx_accounts (
  uid TEXT PRIMARY KEY NOT NULL CHECK(length(uid)=64),
  username TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(length(username) BETWEEN 4 AND 24),
  salt TEXT NOT NULL CHECK(length(salt)=32),
  verifier TEXT NOT NULL CHECK(length(verifier)=64),
  created INTEGER NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0 CHECK(disabled IN (0,1))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qx_sessions (
  token_digest TEXT PRIMARY KEY NOT NULL CHECK(length(token_digest)=64),
  uid TEXT NOT NULL REFERENCES qx_accounts(uid),
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL CHECK(expires>created),
  revoked INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS qx_sessions_user ON qx_sessions(uid,expires);

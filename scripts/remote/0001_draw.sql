CREATE TABLE IF NOT EXISTS qx_daily_rooms (
  _id TEXT PRIMARY KEY NOT NULL CHECK (length(_id) = 17),
  due INTEGER NOT NULL CHECK (typeof(due) = 'integer' AND due BETWEEN 0 AND 8640000000000000),
  data TEXT NOT NULL CHECK (length(data) BETWEEN 2 AND 700000),
  rev INTEGER NOT NULL DEFAULT 1 CHECK (rev > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS qx_daily_due ON qx_daily_rooms (due, _id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qx_daily_ops (
  _id TEXT PRIMARY KEY NOT NULL CHECK (length(_id) = 64),
  room TEXT NOT NULL REFERENCES qx_daily_rooms(_id),
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
  at INTEGER NOT NULL CHECK (typeof(at) = 'integer' AND at BETWEEN 0 AND 8640000000000000),
  rev INTEGER NOT NULL DEFAULT 1 CHECK (rev > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qx_daily_mine (
  _id TEXT PRIMARY KEY NOT NULL CHECK (length(_id) = 48),
  actor TEXT NOT NULL CHECK (length(actor) = 64),
  room TEXT NOT NULL REFERENCES qx_daily_rooms(_id),
  rev INTEGER NOT NULL DEFAULT 1 CHECK (rev > 0),
  UNIQUE (actor, room)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS qx_daily_by_actor ON qx_daily_mine (actor, _id, room);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qx_daily_trails (
  _id TEXT PRIMARY KEY NOT NULL CHECK (length(_id) = 64),
  room TEXT NOT NULL REFERENCES qx_daily_rooms(_id),
  history TEXT NOT NULL CHECK (length(history) BETWEEN 2 AND 12000),
  misses INTEGER NOT NULL CHECK (typeof(misses) = 'integer' AND misses >= 0),
  rev INTEGER NOT NULL DEFAULT 1 CHECK (rev > 0)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qx_daily_conflict (expected INTEGER NOT NULL);

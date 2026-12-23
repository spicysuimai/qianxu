CREATE TABLE IF NOT EXISTS qx_gate_series (
  series TEXT PRIMARY KEY NOT NULL REFERENCES qx_daily_rooms(_id),
  master TEXT NOT NULL CHECK (length(master)=64)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qx_gate_claim (
  series TEXT NOT NULL REFERENCES qx_gate_series(series),
  serial INTEGER NOT NULL CHECK (serial BETWEEN 1 AND 300),
  owner TEXT NOT NULL CHECK(length(owner)=64),
  claimed_at INTEGER NOT NULL,
  PRIMARY KEY (series, serial),
  UNIQUE (series, owner)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS qx_pulse (
  id INTEGER PRIMARY KEY CHECK (id=1),
  started INTEGER NOT NULL,
  finished INTEGER NOT NULL,
  status TEXT NOT NULL
);

-- Places in the queue at the bar, held by guests from their own phones.

CREATE TABLE IF NOT EXISTS places (
	id TEXT PRIMARY KEY,
	event_id TEXT NOT NULL,
	-- 1, 2, 3 … within the event: what the guest shows and the bartender calls.
	number INTEGER NOT NULL,
	at TEXT NOT NULL,
	status TEXT NOT NULL,
	called_at TEXT,
	name TEXT,
	-- Hashes of the private key the guest holds and of their phone's id. Empty when the
	-- bar gave the number out by hand.
	place_key TEXT,
	device TEXT,
	UNIQUE (event_id, number)
);
CREATE INDEX IF NOT EXISTS places_by_status ON places (event_id, status, number);
-- One open place per phone.
CREATE UNIQUE INDEX IF NOT EXISTS places_open_device ON places (event_id, device) WHERE status IN ('waiting', 'called');

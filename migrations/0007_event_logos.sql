-- Pictures for event logos. The event in `core` holds the id of the one it uses.
CREATE TABLE IF NOT EXISTS event_logos (
	id TEXT PRIMARY KEY,
	type TEXT NOT NULL,
	data BLOB NOT NULL
);

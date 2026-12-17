-- Guests ordering from their own phones, without an account.

-- A hash of the private key the guest holds for their order, and of their phone's id.
ALTER TABLE orders ADD COLUMN guest_key TEXT;
ALTER TABLE orders ADD COLUMN device TEXT;
CREATE INDEX IF NOT EXISTS orders_by_device ON orders (device);

-- Recent guest orders by phone, network and table code, for the rate limits.
-- `who` is a keyed hash: no phone ids or network addresses are kept.
CREATE TABLE IF NOT EXISTS guest_hits (
	kind TEXT NOT NULL,
	who TEXT NOT NULL,
	at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS guest_hits_by_who ON guest_hits (kind, who, at);
CREATE INDEX IF NOT EXISTS guest_hits_by_at ON guest_hits (at);

-- Where to send a "your order is ready" alert. Removed once the order is served.
CREATE TABLE IF NOT EXISTS push_subs (
	order_id TEXT NOT NULL,
	endpoint TEXT NOT NULL,
	PRIMARY KEY (order_id, endpoint)
);

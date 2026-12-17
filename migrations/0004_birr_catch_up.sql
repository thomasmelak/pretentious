-- Catch-up for 0003, which only ran for a bar still in dollars. The live bar had already
-- been switched to ETB by hand, so its prices stayed at 12, 13 and so on. Sir wants every
-- drink between 1,500 and 2,000 ETB: a price under 100 is moved there by 0003's rule
-- ($10 is 1,500, +100 per dollar, rounded to 50), and anything else under 1,500 goes to 1,500.
-- Covers every event's menu and the bar's own recipes. Free drinks (0) are left alone.
UPDATE core
SET
	rev = rev + 1,
	data = (
		WITH RECURSIVE
			prices (n, path, usd) AS (
				SELECT row_number() OVER (ORDER BY fullkey), fullkey, value
				FROM json_tree(core.data)
				WHERE key = 'price'
					AND type IN ('integer', 'real')
					AND value > 0 AND value < 1500
					AND (fullkey LIKE '$.events[%].items[%].price' OR fullkey LIKE '$.customRecipes[%].price')
			),
			fold (i, doc) AS (
				SELECT 0, json_set(core.data, '$.rev', core.rev + 1)
				UNION ALL
				SELECT
					fold.i + 1,
					json_set(
						fold.doc,
						prices.path,
						CASE WHEN prices.usd < 100
							THEN CAST(max(1500, min(2000, round((1500 + (prices.usd - 10) * 100) / 50.0) * 50)) AS INTEGER)
							ELSE 1500
						END
					)
				FROM fold JOIN prices ON prices.n = fold.i + 1
			)
		SELECT doc FROM fold ORDER BY i DESC LIMIT 1
	)
WHERE id = 1 AND json_extract(data, '$.currency') = 'ETB';

-- Prices move from US dollars to Ethiopian birr (Sir, 2026-12-17).
-- The bar's currency becomes ETB, and every price still in dollars (under 100) on an event's
-- menu or on the bar's own recipes moves into the 1,500-2,000 birr range: $10 is 1,500,
-- each dollar above that adds 100, rounded to 50, and nothing goes outside the range.
-- Ingredient costs are left alone: they need real birr prices from the bar.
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
					AND value < 100
					AND (fullkey LIKE '$.events[%].items[%].price' OR fullkey LIKE '$.customRecipes[%].price')
			),
			fold (i, doc) AS (
				SELECT 0, json_set(core.data, '$.currency', 'ETB', '$.rev', core.rev + 1)
				UNION ALL
				SELECT
					fold.i + 1,
					json_set(
						fold.doc,
						prices.path,
						CAST(max(1500, min(2000, round((1500 + (prices.usd - 10) * 100) / 50.0) * 50)) AS INTEGER)
					)
				FROM fold JOIN prices ON prices.n = fold.i + 1
			)
		SELECT doc FROM fold ORDER BY i DESC LIMIT 1
	)
WHERE id = 1 AND json_extract(data, '$.currency') = 'USD';

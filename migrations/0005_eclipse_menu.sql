-- The Eclipse menu (Sir, 2026-12-30): six long drinks at 600-800 birr and a 35 ml shot of
-- each at 300 replace what is on the "Eclipse Day One" menu. Their ingredients are marked
-- in stock, so guests see the drinks; anything not bought is switched off in Inventory.
-- Does nothing if there is no event of that name. Past orders are untouched.
UPDATE core
SET
	rev = rev + 1,
	data = (
		SELECT json_set(
			core.data,
			'$.rev', core.rev + 1,
			'$.events[' || e.key || '].items', json('[
				{"recipeId":"penumbra","price":600},
				{"recipeId":"diamond-ring","price":600},
				{"recipeId":"blood-moon","price":700},
				{"recipeId":"solar-flare","price":700},
				{"recipeId":"totality","price":800},
				{"recipeId":"white-halo","price":800},
				{"recipeId":"penumbra-shot","price":300},
				{"recipeId":"diamond-ring-shot","price":300},
				{"recipeId":"blood-moon-shot","price":300},
				{"recipeId":"solar-flare-shot","price":300},
				{"recipeId":"totality-shot","price":300},
				{"recipeId":"white-halo-shot","price":300}
			]'),
			'$.stock', json((
				SELECT json_group_array(value)
				FROM (
					SELECT value FROM json_each(core.data, '$.stock')
					UNION
					SELECT value FROM json_each('["gin","vodka","lemon","soda","tonic","orgeat","mint-syrup","lemon-syrup","blackcurrant-syrup","raspberry-syrup","peach-syrup"]')
				)
			))
		)
		FROM json_each(core.data, '$.events') AS e
		WHERE json_extract(e.value, '$.name') = 'Eclipse Day One'
		LIMIT 1
	)
WHERE id = 1
	AND EXISTS (
		SELECT 1 FROM json_each(core.data, '$.events') AS e
		WHERE json_extract(e.value, '$.name') = 'Eclipse Day One'
	);

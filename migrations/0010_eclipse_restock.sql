-- The Eclipse menu, fitted to what was bought (Sir, 2026-12-30): no scotch or absinthe, and strawberry syrup in
-- place of peach. Solar Flare and the Sunspot shot take strawberry, Ring of Fire becomes a vodka
-- drink (put back if it was taken off), and Black Sun leaves the menu and stays on the Recipes screen. Event Horizon, a gin and tonic, joins.
-- Umbra, Ring of Fire and the Dark Matter shot are made without absinthe.
-- Scotch, absinthe and peach syrup are marked out of stock. Everything else on the menu is left as it is.
-- Does nothing if there is no event named "Eclipse Day One". Past orders are untouched.
WITH drink AS (
	SELECT value, json_extract(value, '$.id') AS id FROM json_each('[
		{"id": "solar-flare", "color": "#F0625A", "note": "Vodka and ripe strawberry, sharpened with lime.", "ingredients": [{"id": "vodka", "amount": "45 ml"}, {"id": "strawberry-syrup", "amount": "15 ml"}, {"id": "lime", "amount": "20 ml"}]},
		{"id": "ring-of-fire", "style": "Shaken · Strong", "price": 800, "name": "Ring of Fire", "glass": "Rocks", "custom": true, "profile": "sour", "garnish": "Lime wheel", "method": "Shake hard with ice and strain over fresh ice.", "color": "#D9304F", "note": "Vodka, raspberry and lime. Strong, sharp and dry.", "ingredients": [{"id": "vodka", "amount": "60 ml"}, {"id": "lime", "amount": "15 ml"}, {"id": "raspberry-syrup", "amount": "7.5 ml"}]},
		{"id": "sunspot", "color": "#F27D72", "note": "Vodka and ripe strawberry. Soft, sweet and warm.", "method": "Pour 35 ml ice-cold from the bottle. For 20: 450 ml vodka, 250 ml strawberry syrup.", "ingredients": [{"id": "vodka", "amount": "22.5 ml"}, {"id": "strawberry-syrup", "amount": "12.5 ml"}]},
		{"id": "umbra", "note": "Gin and lime with a little lemon. Strong and dry, the darkest part of the shadow.", "ingredients": [{"id": "gin", "amount": "60 ml"}, {"id": "lime", "amount": "12.5 ml"}, {"id": "lemon-syrup", "amount": "7.5 ml"}]},
		{"id": "dark-matter", "style": "Batched · Fruity", "color": "#E9DC8F", "profile": "fruity", "note": "Gin and sweet lemon. Small, smooth and strong.", "method": "Pour 35 ml ice-cold from the bottle. For 20: 450 ml gin, 250 ml lemon syrup.", "ingredients": [{"id": "gin", "amount": "22.5 ml"}, {"id": "lemon-syrup", "amount": "12.5 ml"}]},
		{"id": "event-horizon", "name": "Event Horizon", "style": "Built · Long", "glass": "Highball", "price": 700, "custom": true, "profile": "long", "color": "#DCE6EA", "note": "Gin, tonic and lime. Cold, dry and a little bitter.", "garnish": "Lime wheel", "method": "Fill the cup with ice, add the gin, top with cold tonic and stir once.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "tonic", "amount": "120 ml"}]}
	]')
)
UPDATE core
SET
	rev = rev + 1,
	data = (
		SELECT json_set(
			core.data,
			'$.rev', core.rev + 1,
			'$.customRecipes', json((
				SELECT json_group_array(json(value))
				FROM (
					SELECT coalesce(json_patch(r.value, d.value), r.value) AS value
					FROM json_each(core.data, '$.customRecipes') AS r
					LEFT JOIN drink AS d ON d.id = json_extract(r.value, '$.id')
					UNION ALL
					SELECT value FROM drink
					WHERE json_extract(value, '$.name') IS NOT NULL
						AND id NOT IN (
							SELECT json_extract(value, '$.id') FROM json_each(core.data, '$.customRecipes')
						)
				)
			)),
			'$.events[' || e.key || '].items', json((
				SELECT json_group_array(json(value))
				FROM (
					SELECT CASE json_extract(value, '$.recipeId')
						WHEN 'ring-of-fire' THEN json_set(value, '$.price', 800)
						ELSE value
					END AS value
					FROM json_each(e.value, '$.items')
					WHERE json_extract(value, '$.recipeId') NOT IN ('black-sun', 'event-horizon')
					UNION ALL
					SELECT '{"recipeId": "ring-of-fire", "price": 800}'
					WHERE NOT EXISTS (
						SELECT 1 FROM json_each(e.value, '$.items')
						WHERE json_extract(value, '$.recipeId') = 'ring-of-fire'
					)
					UNION ALL
					SELECT '{"recipeId": "event-horizon", "price": 700}'
				)
			)),
			'$.stock', json((
				SELECT json_group_array(value)
				FROM (
					SELECT value FROM json_each(core.data, '$.stock') WHERE value NOT IN ('scotch', 'absinthe', 'peach-syrup')
					UNION
					SELECT value FROM json_each('["strawberry-syrup", "tonic"]')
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

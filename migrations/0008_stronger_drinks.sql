-- Medium and strong drinks for the Eclipse menu (Sir, 2026-12-30), saved as the bar's own data.
-- Lime juice replaces lemon juice in every Eclipse recipe. Solar Flare and White Halo become shaken
-- sours without soda. New: Ring of Fire, Umbra and Black Sun. Afterglow leaves the menu and stays on
-- the Recipes screen. The two scotch drinks are not sold as shots, because there is one bottle.
-- Recipes that exist are updated in place, new ones are added, and the rest are left alone. Does
-- nothing if there is no event named "Eclipse Day One". Past orders are untouched.
WITH drink AS (
	SELECT value, json_extract(value, '$.id') AS id FROM json_each('[
						{"id": "first-light", "garnish": "Lime wheel", "note": "Gin and lemon, with one bright flash.", "method": "Build over ice and top with soda.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "lemon-syrup", "amount": "15 ml"}, {"id": "lime", "amount": "7.5 ml"}, {"id": "soda", "amount": "120 ml"}]},
						{"id": "blood-moon", "garnish": "Lime wheel", "method": "Build over ice and top with soda.", "ingredients": [{"id": "vodka", "amount": "45 ml"}, {"id": "raspberry-syrup", "amount": "15 ml"}, {"id": "lime", "amount": "7.5 ml"}, {"id": "soda", "amount": "120 ml"}]},
						{"id": "solar-flare", "style": "Shaken · Sour", "glass": "Rocks", "profile": "sour", "garnish": "Lime wheel", "note": "Vodka and ripe peach, sharpened with lime.", "method": "Shake hard with ice and strain over fresh ice.", "ingredients": [{"id": "vodka", "amount": "45 ml"}, {"id": "peach-syrup", "amount": "15 ml"}, {"id": "lime", "amount": "20 ml"}]},
						{"id": "white-halo", "style": "Shaken · Sour", "glass": "Rocks", "profile": "sour", "garnish": "Lime wheel", "note": "Gin and almond, pale and sharp. Contains almonds.", "method": "Shake hard with ice and strain over fresh ice. Rinse the shaker and jigger afterwards: orgeat is almond.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "orgeat", "amount": "15 ml"}, {"id": "lime", "amount": "20 ml"}]},
						{"id": "ring-of-fire", "name": "Ring of Fire", "style": "Shaken · Sour", "glass": "Rocks", "price": 900, "custom": true, "profile": "sour", "color": "#E08A2E", "garnish": "Lime wheel", "note": "Scotch, lemon and lime. Bright all the way round the edge.", "method": "Shake hard with ice and strain over fresh ice.", "ingredients": [{"id": "scotch", "amount": "45 ml"}, {"id": "lemon-syrup", "amount": "15 ml"}, {"id": "lime", "amount": "20 ml"}]},
						{"id": "umbra", "name": "Umbra", "style": "Shaken · Strong", "glass": "Rocks", "price": 800, "custom": true, "profile": "sour", "color": "#C9D8A0", "garnish": "Lime wheel", "note": "Gin and absinthe, dry and herbal. The darkest part of the shadow.", "method": "Shake hard with ice and strain over fresh ice.", "ingredients": [{"id": "gin", "amount": "60 ml"}, {"id": "absinthe", "amount": "5 ml"}, {"id": "lime", "amount": "12.5 ml"}, {"id": "lemon-syrup", "amount": "7.5 ml"}]},
						{"id": "black-sun", "name": "Black Sun", "style": "Stirred · Strong", "glass": "Rocks", "price": 1000, "custom": true, "profile": "stirred", "color": "#8A4B1F", "garnish": "Lime peel", "note": "Scotch with a breath of absinthe. Dry, slow and very strong.", "method": "Stir with ice for 20 seconds and strain over fresh ice.", "ingredients": [{"id": "scotch", "amount": "60 ml"}, {"id": "lemon-syrup", "amount": "5 ml"}, {"id": "absinthe", "amount": "2.5 ml"}]},
						{"id": "afterglow", "garnish": "Lime wheel", "method": "Build over ice and top with soda.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "peach-syrup", "amount": "7.5 ml"}, {"id": "raspberry-syrup", "amount": "7.5 ml"}, {"id": "lime", "amount": "7.5 ml"}, {"id": "soda", "amount": "120 ml"}]},
						{"id": "totality", "garnish": "Lime wheel", "method": "Build over ice and top with tonic.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "blackcurrant-syrup", "amount": "15 ml"}, {"id": "lime", "amount": "7.5 ml"}, {"id": "tonic", "amount": "120 ml"}]}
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
			'$.events[' || e.key || '].items', json('[
				{"recipeId": "first-light", "price": 600, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "blood-moon", "price": 700, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "solar-flare", "price": 700, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "white-halo", "price": 800, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "ring-of-fire", "price": 900},
				{"recipeId": "umbra", "price": 800, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "black-sun", "price": 1000}
			]'),
			'$.stock', json((
				SELECT json_group_array(value)
				FROM (
					SELECT value FROM json_each(core.data, '$.stock') WHERE value <> 'lemon'
					UNION
					SELECT value FROM json_each('["gin", "vodka", "scotch", "absinthe", "lime", "soda", "lemon-syrup", "raspberry-syrup", "peach-syrup", "orgeat"]')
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

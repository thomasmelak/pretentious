-- The Eclipse menu (Sir, 2026-12-30), saved as the bar's own data: six house recipes that can be
-- edited or deleted on the Recipes screen. Five open on the "Eclipse Day One" menu at 600-800
-- birr (First Light, Blood Moon, Solar Flare, White Halo, Afterglow), each also sold as a 35 ml
-- shot at 300. They replace what is on that menu now, and their ingredients are marked in stock
-- so guests see them. The sixth, Totality, waits on the Recipes screen until its ingredients are
-- bought. Does nothing if there is no event of that name. Past orders are untouched.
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
					SELECT value FROM json_each(core.data, '$.customRecipes')
					UNION ALL
					SELECT value FROM json_each('[
						{"id": "first-light", "name": "First Light", "style": "Built · Long", "glass": "Highball", "price": 600, "custom": true, "profile": "long", "color": "#F2E28C", "note": "Gin and lemon, with one bright flash.", "garnish": "Lemon wheel", "method": "Build over ice and top with soda. From a batch of spirit and syrup: pour 60 ml, then add the lemon.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "lemon-syrup", "amount": "15 ml"}, {"id": "lemon", "amount": "10 ml"}, {"id": "soda", "amount": "120 ml"}]},
						{"id": "blood-moon", "name": "Blood Moon", "style": "Built · Long", "glass": "Highball", "price": 700, "custom": true, "profile": "long", "color": "#D43A5A", "note": "Vodka and raspberry, red for all the right reasons.", "garnish": "Lemon wheel", "method": "Build over ice and top with soda. From a batch of spirit and syrup: pour 60 ml, then add the lemon.", "ingredients": [{"id": "vodka", "amount": "45 ml"}, {"id": "raspberry-syrup", "amount": "15 ml"}, {"id": "lemon", "amount": "10 ml"}, {"id": "soda", "amount": "120 ml"}]},
						{"id": "solar-flare", "name": "Solar Flare", "style": "Built · Long", "glass": "Highball", "price": 700, "custom": true, "profile": "long", "color": "#F5A65B", "note": "Vodka and ripe peach. Warm, with a flicker of trouble.", "garnish": "Lemon wheel", "method": "Build over ice and top with soda. From a batch of spirit and syrup: pour 60 ml, then add the lemon.", "ingredients": [{"id": "vodka", "amount": "45 ml"}, {"id": "peach-syrup", "amount": "15 ml"}, {"id": "lemon", "amount": "10 ml"}, {"id": "soda", "amount": "120 ml"}]},
						{"id": "totality", "name": "Totality", "style": "Built · Long", "glass": "Highball", "price": 800, "custom": true, "profile": "long", "color": "#5B2A6B", "note": "Gin and blackcurrant, as dark as the day gets.", "garnish": "Lemon wheel", "method": "Build over ice and top with tonic. From a batch of spirit and syrup: pour 60 ml, then add the lemon.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "blackcurrant-syrup", "amount": "15 ml"}, {"id": "lemon", "amount": "10 ml"}, {"id": "tonic", "amount": "120 ml"}]},
						{"id": "white-halo", "name": "White Halo", "style": "Built · Long", "glass": "Highball", "price": 800, "custom": true, "profile": "long", "color": "#F1EBDC", "note": "Gin and almond, pale and glowing. Contains almonds.", "garnish": "Lemon wheel", "method": "Build over ice and top with soda. From a batch of spirit and syrup: pour 60 ml, then add the lemon.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "orgeat", "amount": "15 ml"}, {"id": "lemon", "amount": "10 ml"}, {"id": "soda", "amount": "120 ml"}]},
						{"id": "afterglow", "name": "Afterglow", "style": "Built · Long", "glass": "Highball", "price": 700, "custom": true, "profile": "long", "color": "#F0806A", "note": "Gin, peach and raspberry. What the sky does when the show is over.", "garnish": "Lemon wheel", "method": "Build over ice and top with soda. From a batch of spirit and syrup: pour 60 ml, then add the lemon.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "peach-syrup", "amount": "7.5 ml"}, {"id": "raspberry-syrup", "amount": "7.5 ml"}, {"id": "lemon", "amount": "10 ml"}, {"id": "soda", "amount": "120 ml"}]}
					]')
					WHERE json_extract(value, '$.id') NOT IN (
						SELECT json_extract(value, '$.id') FROM json_each(core.data, '$.customRecipes')
					)
				)
			)),
			'$.events[' || e.key || '].items', json('[
				{"recipeId": "first-light", "price": 600, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "blood-moon", "price": 700, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "solar-flare", "price": 700, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "white-halo", "price": 800, "shot": {"price": 300, "ml": 35}},
				{"recipeId": "afterglow", "price": 700, "shot": {"price": 300, "ml": 35}}
			]'),
			'$.stock', json((
				SELECT json_group_array(value)
				FROM (
					SELECT value FROM json_each(core.data, '$.stock')
					UNION
					SELECT value FROM json_each('["gin", "vodka", "lemon", "soda", "lemon-syrup", "raspberry-syrup", "peach-syrup", "orgeat"]')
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

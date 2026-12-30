-- Shots with their own recipes for the Eclipse menu (Sir, 2026-12-30), saved as the bar's own data:
-- sweet, fruity, nutty, herbal and one sour. They replace the shots worked out from the long drinks,
-- which stay on the menu at their prices. Every ingredient is already used by those drinks. Does
-- nothing if there is no event named "Eclipse Day One". Past orders are untouched.
WITH fresh AS (
	SELECT value, json_extract(value, '$.id') AS id FROM json_each('[
		{"id": "red-dwarf", "name": "Red Dwarf", "style": "Batched · Fruity", "glass": "Shot", "price": 300, "custom": true, "profile": "fruity", "color": "#C9284A", "note": "Vodka and raspberry. Small, red and sweet.", "method": "Pour 35 ml ice-cold from the bottle. For 20: 450 ml vodka, 250 ml raspberry syrup.", "ingredients": [{"id": "vodka", "amount": "22.5 ml"}, {"id": "raspberry-syrup", "amount": "12.5 ml"}]},
		{"id": "sunspot", "name": "Sunspot", "style": "Batched · Fruity", "glass": "Shot", "price": 300, "custom": true, "profile": "fruity", "color": "#F5A65B", "note": "Vodka and ripe peach. Soft, sweet and warm.", "method": "Pour 35 ml ice-cold from the bottle. For 20: 450 ml vodka, 250 ml peach syrup.", "ingredients": [{"id": "vodka", "amount": "22.5 ml"}, {"id": "peach-syrup", "amount": "12.5 ml"}]},
		{"id": "moonmilk", "name": "Moonmilk", "style": "Batched · Rich", "glass": "Shot", "price": 300, "custom": true, "profile": "rich", "color": "#F1EBDC", "note": "Gin and almond, sweet and nutty. Contains almonds.", "method": "Pour 35 ml ice-cold from the bottle. For 20: 450 ml gin, 250 ml orgeat. Turn the bottle over first, and keep a jigger just for this one: orgeat is almond.", "ingredients": [{"id": "gin", "amount": "22.5 ml"}, {"id": "orgeat", "amount": "12.5 ml"}]},
		{"id": "dark-matter", "name": "Dark Matter", "style": "Batched · Herbal", "glass": "Shot", "price": 300, "custom": true, "profile": "herbal", "color": "#7FA05A", "note": "Gin and absinthe. Anise, herbs and a sweet finish.", "method": "Pour 35 ml ice-cold from the bottle. For 20: 400 ml gin, 50 ml absinthe, 250 ml lemon syrup.", "ingredients": [{"id": "gin", "amount": "20 ml"}, {"id": "absinthe", "amount": "2.5 ml"}, {"id": "lemon-syrup", "amount": "12.5 ml"}]},
		{"id": "first-spark", "name": "First Spark", "style": "Batched · Sour", "glass": "Shot", "price": 300, "custom": true, "profile": "sour", "color": "#E6E07A", "note": "Gin, lemon and lime. The one that bites.", "method": "Pour 35 ml ice-cold from the bottle. For 20: 400 ml gin, 150 ml lemon syrup, 150 ml lime juice. Make it fresh each day.", "ingredients": [{"id": "gin", "amount": "20 ml"}, {"id": "lemon-syrup", "amount": "7.5 ml"}, {"id": "lime", "amount": "7.5 ml"}]}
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
					SELECT value FROM json_each(core.data, '$.customRecipes')
					UNION ALL
					SELECT value FROM fresh
					WHERE id NOT IN (
						SELECT json_extract(value, '$.id') FROM json_each(core.data, '$.customRecipes')
					)
				)
			)),
			'$.events[' || e.key || '].items', json((
				SELECT json_group_array(json(value))
				FROM (
					SELECT json_remove(value, '$.shot') AS value FROM json_each(e.value, '$.items')
					WHERE json_extract(value, '$.recipeId') NOT IN (SELECT id FROM fresh)
					UNION ALL
					SELECT value FROM json_each('[
						{"recipeId": "red-dwarf", "price": 300},
						{"recipeId": "sunspot", "price": 300},
						{"recipeId": "moonmilk", "price": 300},
						{"recipeId": "dark-matter", "price": 300},
						{"recipeId": "first-spark", "price": 300}
					]')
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

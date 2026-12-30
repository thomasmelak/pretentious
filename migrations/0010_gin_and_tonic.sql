-- A gin and tonic for the Eclipse menu (Sir, 2026-12-30), saved as the bar's own data. Added after
-- what is on the menu now, with tonic marked in stock. Does nothing if there is no event named
-- "Eclipse Day One" or the drink is already saved. Past orders are untouched.
WITH drink AS (SELECT '{"id": "eclipse-gin-tonic", "name": "Event Horizon", "style": "Built · Long", "glass": "Highball", "price": 700, "custom": true, "profile": "long", "color": "#DCE6EA", "note": "Gin, tonic and lime. Cold, dry and a little bitter.", "garnish": "Lime wheel", "method": "Fill the cup with ice, add the gin, top with cold tonic and stir once.", "ingredients": [{"id": "gin", "amount": "45 ml"}, {"id": "tonic", "amount": "120 ml"}]}' AS value)
UPDATE core
SET
	rev = rev + 1,
	data = (
		SELECT json_set(
			core.data,
			'$.rev', core.rev + 1,
			'$.customRecipes[#]', json((SELECT value FROM drink)),
			'$.events[' || e.key || '].items[#]', json('{"recipeId": "eclipse-gin-tonic", "price": 700}'),
			'$.stock', json((
				SELECT json_group_array(value)
				FROM (SELECT value FROM json_each(core.data, '$.stock') UNION SELECT 'tonic')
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
	)
	AND NOT EXISTS (
		SELECT 1 FROM json_each(core.data, '$.customRecipes') AS r
		WHERE json_extract(r.value, '$.id') = 'eclipse-gin-tonic'
	);

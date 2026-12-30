import { CATEGORIES, FAMILIES, INGREDIENTS, PROFILES, RECIPES } from './catalog.ts';
import { allIngredients, findRecipe, SHOT_RANGE } from './logic.ts';
import { usage } from './measure.ts';
import type { Category, CoreState, Family, Ingredient, MenuItem, Op, Recipe } from './types.ts';
import { THEME_IDS } from './types.ts';

const text = (value: unknown, max: number): string =>
	String(value ?? '')
		.trim()
		.slice(0, max);

const price = (value: unknown): number => {
	const n = Math.round(Number(value) * 100) / 100;
	return Number.isFinite(n) && n >= 0 ? Math.min(n, 100000) : 0;
};

const amount = (value: unknown): number => {
	const n = Math.round(Number(value) * 100) / 100;
	return Number.isFinite(n) && n > 0 ? Math.min(n, 1_000_000) : 0;
};

const builtInIngredients = new Set(INGREDIENTS.map((i) => i.id));
const builtInRecipes = new Set(RECIPES.map((r) => r.id));

const color = (value: unknown): string | undefined => {
	const c = text(value, 7);
	return /^#[0-9a-fA-F]{6}$/.test(c) ? c.toUpperCase() : undefined;
};

function cleanFamily(category: Category, value: unknown): Family | undefined {
	if (category !== 'spirit') return undefined;
	return FAMILIES.find((f) => f.id === value)?.id;
}

function cleanIngredient(input: Ingredient): Ingredient {
	const name = text(input.name, 60);
	if (!name) throw new Error('Give the ingredient a name.');
	if (!CATEGORIES.some((c) => c.id === input.category)) throw new Error('Unknown category.');
	const family = cleanFamily(input.category, input.family);
	return { id: text(input.id, 60), name, category: input.category, ...(family ? { family } : {}) };
}

function cleanRecipe(input: Recipe): Recipe {
	const profile = PROFILES.find((p) => p.id === input.profile)?.id;
	const hex = color(input.color);
	return {
		...(profile ? { profile } : {}),
		...(hex ? { color: hex } : {}),
		id: text(input.id, 60),
		name: text(input.name, 80),
		style: text(input.style, 80),
		glass: text(input.glass, 40),
		method: text(input.method, 600),
		note: text(input.note, 200),
		garnish: text(input.garnish, 80) || undefined,
		price: price(input.price),
		custom: true,
		ingredients: (Array.isArray(input.ingredients) ? input.ingredients : [])
			.slice(0, 20)
			.map((i) => ({
				id: text(i.id, 60),
				amount: text(i.amount, 30),
				...(i.optional ? { optional: true } : {})
			}))
			.filter((i) => i.id)
	};
}

/**
 * Apply one bartender action to the bar's state. Pure: returns a new state and
 * throws an Error with a guest-safe message when the action makes no sense.
 * The server runs this as the source of truth; the app runs it to update instantly.
 */
export function applyOp(state: CoreState, op: Op): CoreState {
	const s: CoreState = structuredClone(state);
	const event = (id: string) => {
		const found = s.events.find((e) => e.id === id);
		if (!found) throw new Error('That event no longer exists.');
		return found;
	};

	switch (op.type) {
		case 'level.set': {
			const id = text(op.id, 60);
			if (!allIngredients(s).some((i) => i.id === id)) throw new Error('That ingredient no longer exists.');
			const unit = op.unit === 'each' ? 'each' : 'ml';
			const full = amount(op.full);
			if (!full) throw new Error('Say how much a full restock holds.');
			const size = unit === 'ml' && op.size !== undefined ? amount(op.size) : 0;
			s.levels = {
				...s.levels,
				[id]: { unit, full, left: Math.min(amount(op.left), full), ...(size ? { size } : {}) }
			};
			break;
		}
		case 'cost.set': {
			const id = text(op.id, 60);
			if (!allIngredients(s).some((i) => i.id === id)) throw new Error('That ingredient no longer exists.');
			const size = amount(op.size);
			if (!size) throw new Error('Say how much the price buys.');
			const unit = op.unit === 'each' ? 'each' : 'ml';
			s.costs = { ...s.costs, [id]: { price: price(op.price), size, unit } };
			break;
		}
		case 'cost.clear': {
			if (s.costs) delete s.costs[op.id];
			break;
		}
		case 'level.clear': {
			if (s.levels) delete s.levels[op.id];
			break;
		}
		case 'level.restock': {
			const level = s.levels?.[op.id];
			if (!level) throw new Error('That ingredient is not being counted.');
			level.left = level.full;
			if (!s.stock.includes(op.id)) s.stock.push(op.id);
			break;
		}
		case 'pour': {
			const qty = Math.trunc(Number(op.qty));
			if (!s.levels || !qty || Math.abs(qty) > 999) break;
			const recipe = findRecipe(s, op.recipeId);
			if (!recipe) break;
			const category = new Map(allIngredients(s).map((i) => [i.id, i.category]));
			for (const i of recipe.ingredients) {
				const level = s.levels[i.id];
				// Optional ingredients may or may not have gone in, so they are not counted.
				if (!level || i.optional) continue;
				const use = usage(i.amount, category.get(i.id));
				if (!use || use.unit !== level.unit) continue;
				// Allowed below zero, so an undo after running dry still adds up.
				level.left = Math.round((level.left - use.n * qty) * 100) / 100;
			}
			break;
		}
		case 'stock.set': {
			const stock = new Set(s.stock);
			for (const id of op.ids) {
				if (op.inStock) stock.add(text(id, 60));
				else stock.delete(id);
			}
			s.stock = [...stock];
			break;
		}
		case 'ingredient.add': {
			const id = text(op.id, 60);
			const name = text(op.name, 60);
			if (!id || !name) throw new Error('Give the ingredient a name.');
			if (builtInIngredients.has(id) || s.customIngredients.some((i) => i.id === id)) {
				throw new Error(`${name} is already in the list.`);
			}
			const clean = cleanIngredient({ id, name, category: op.category, family: op.family });
			s.customIngredients.push({ ...clean, custom: true });
			if (!s.stock.includes(id)) s.stock.push(id);
			break;
		}
		case 'ingredient.update': {
			const clean = cleanIngredient(op.ingredient);
			const index = s.customIngredients.findIndex((i) => i.id === clean.id);
			if (builtInIngredients.has(clean.id)) {
				// Editing a built-in keeps its id, so recipes that use it follow along.
				const edited = { ...clean, edited: true };
				if (index === -1) s.customIngredients.push(edited);
				else s.customIngredients[index] = edited;
			} else if (index === -1) {
				throw new Error('That ingredient no longer exists.');
			} else {
				s.customIngredients[index] = { ...clean, custom: true };
			}
			break;
		}
		case 'ingredient.remove': {
			if (builtInIngredients.has(op.id)) {
				// A built-in cannot be deleted; this puts back its original name and shelf.
				s.customIngredients = s.customIngredients.filter((i) => i.id !== op.id);
				break;
			}
			const users = s.customRecipes.filter((r) => r.ingredients.some((i) => i.id === op.id));
			if (users.length) {
				throw new Error(`${users.map((r) => r.name).join(', ')} still ${users.length > 1 ? 'use' : 'uses'} this ingredient.`);
			}
			s.customIngredients = s.customIngredients.filter((i) => i.id !== op.id);
			s.stock = s.stock.filter((id) => id !== op.id);
			if (s.costs) delete s.costs[op.id];
			if (s.levels) delete s.levels[op.id];
			break;
		}
		case 'recipe.add': {
			const recipe = cleanRecipe(op.recipe);
			if (!recipe.id || !recipe.name) throw new Error('Give the drink a name.');
			if (recipe.ingredients.length === 0) throw new Error('Add at least one ingredient.');
			if (builtInRecipes.has(recipe.id) || s.customRecipes.some((r) => r.id === recipe.id)) {
				throw new Error(`There is already a drink called ${recipe.name}.`);
			}
			s.customRecipes.push(recipe);
			break;
		}
		case 'recipe.update': {
			const recipe = cleanRecipe(op.recipe);
			const index = s.customRecipes.findIndex((r) => r.id === recipe.id);
			const classic = builtInRecipes.has(recipe.id);
			if (index === -1 && !classic) throw new Error('That recipe no longer exists.');
			if (!recipe.name) throw new Error('Give the drink a name.');
			if (recipe.ingredients.length === 0) throw new Error('Add at least one ingredient.');
			// A changed classic keeps its id, so every menu it is on picks up the change.
			const saved = classic ? { ...recipe, custom: undefined, edited: true } : recipe;
			if (index === -1) s.customRecipes.push(saved);
			else s.customRecipes[index] = saved;
			break;
		}
		case 'recipe.remove': {
			s.customRecipes = s.customRecipes.filter((r) => r.id !== op.id);
			// Removing the bar's version of a classic restores the original, which stays on menus.
			if (!builtInRecipes.has(op.id)) {
				for (const e of s.events) e.items = e.items.filter((i) => i.recipeId !== op.id);
			}
			break;
		}
		case 'event.create': {
			const id = text(op.id, 60);
			const name = text(op.name, 80);
			if (!id || !name) throw new Error('Give the event a name.');
			if (s.events.some((e) => e.id === id)) throw new Error('That event already exists.');
			s.events.push({ id, name, date: text(op.date, 10), items: [] });
			if (!s.activeEventId) s.activeEventId = id;
			break;
		}
		case 'event.update': {
			const e = event(op.id);
			const name = text(op.name, 80);
			if (!name) throw new Error('Give the event a name.');
			e.name = name;
			e.date = text(op.date, 10);
			break;
		}
		case 'event.openBar': {
			const e = event(op.id);
			if (op.open) e.openBar = true;
			else delete e.openBar;
			break;
		}
		case 'event.expect': {
			const e = event(op.id);
			const n = Math.round(Number(op.drinks));
			if (Number.isFinite(n) && n > 0) e.expect = Math.min(n, 100000);
			else delete e.expect;
			break;
		}
		case 'event.guestOrders': {
			const e = event(op.id);
			if (op.on) e.guestOrders = true;
			else delete e.guestOrders;
			break;
		}
		case 'event.guestMode': {
			const e = event(op.id);
			if (!['off', 'queue', 'order'].includes(op.mode)) throw new Error('Unknown guest setting.');
			delete e.guestOrders;
			delete e.queueOnly;
			if (op.mode !== 'off') e.guestOrders = true;
			if (op.mode === 'queue') e.queueOnly = true;
			break;
		}
		case 'event.autoAccept': {
			const e = event(op.id);
			if (op.on) e.autoAccept = true;
			else delete e.autoAccept;
			break;
		}
		case 'event.holdMinutes': {
			const e = event(op.id);
			const n = Math.round(Number(op.minutes));
			if (!Number.isFinite(n) || n < 5 || n > 240) throw new Error('Hold orders for 5 to 240 minutes.');
			e.holdMinutes = n;
			break;
		}
		case 'event.logo': {
			const e = event(op.id);
			if (!op.logo) {
				delete e.logo;
				break;
			}
			const [w, h] = [op.logo.w, op.logo.h].map((n) => Math.round(Number(n)));
			const id = text(op.logo.id, 60);
			if (!id || !(w >= 1 && w <= 4000 && h >= 1 && h <= 4000)) throw new Error('That picture did not work as a logo.');
			const ink = op.logo.ink === 'dark' || op.logo.ink === 'light' ? op.logo.ink : undefined;
			e.logo = { id, w, h, ...(ink ? { ink } : {}) };
			break;
		}
		case 'event.byline': {
			const e = event(op.id);
			const byline = text(op.byline, 60);
			if (byline) e.byline = byline;
			else delete e.byline;
			break;
		}
		case 'event.retireCodes': {
			const e = event(op.id);
			e.codeVersion = (e.codeVersion ?? 0) + 1;
			break;
		}
		case 'event.delete': {
			s.events = s.events.filter((e) => e.id !== op.id);
			if (s.activeEventId === op.id) s.activeEventId = null;
			break;
		}
		case 'event.activate': {
			if (op.id !== null) event(op.id);
			s.activeEventId = op.id;
			break;
		}
		case 'menu.add': {
			const e = event(op.eventId);
			const known = new Set([...builtInRecipes, ...s.customRecipes.map((r) => r.id)]);
			for (const item of op.items as MenuItem[]) {
				if (!known.has(item.recipeId)) continue;
				if (e.items.some((i) => i.recipeId === item.recipeId)) continue;
				e.items.push({ recipeId: item.recipeId, price: price(item.price) });
			}
			break;
		}
		case 'menu.remove': {
			const e = event(op.eventId);
			e.items = e.items.filter((i) => i.recipeId !== op.recipeId);
			break;
		}
		case 'menu.price': {
			const item = event(op.eventId).items.find((i) => i.recipeId === op.recipeId);
			if (item) item.price = price(op.price);
			break;
		}
		case 'menu.shot': {
			const item = event(op.eventId).items.find((i) => i.recipeId === op.recipeId);
			if (!item) throw new Error('That drink is not on the menu.');
			if (!op.shot) {
				delete item.shot;
				break;
			}
			const ml = Math.round(Number(op.shot.ml));
			if (!(ml >= SHOT_RANGE[0] && ml <= SHOT_RANGE[1])) {
				throw new Error(`A shot is ${SHOT_RANGE[0]} to ${SHOT_RANGE[1]} ml.`);
			}
			item.shot = { price: price(op.shot.price), ml };
			break;
		}
		case 'currency.set': {
			const code = text(op.currency, 3).toUpperCase();
			if (!/^[A-Z]{3}$/.test(code)) throw new Error('Use a three-letter currency code, like ETB.');
			s.currency = code;
			break;
		}
		case 'theme.set': {
			if (!THEME_IDS.includes(op.theme)) throw new Error('Unknown theme.');
			if (op.theme === 'peacock') delete s.theme;
			else s.theme = op.theme;
			break;
		}
		default:
			throw new Error('Unknown action.');
	}

	s.rev = state.rev + 1;
	return s;
}

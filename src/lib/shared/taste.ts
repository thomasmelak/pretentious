/**
 * How strong a drink is and what it tastes like, worked out from its recipe, so every drink
 * gets a strength and a flavour shape on the guest menu, the bar's own creations included.
 */
import { usage } from './measure.ts';
import type { Category, Ingredient, RecipeIngredient } from './types.ts';

export const TASTES = [
	{ id: 'sweet', label: 'Sweet' },
	{ id: 'sour', label: 'Sour' },
	{ id: 'bitter', label: 'Bitter' },
	{ id: 'fruity', label: 'Fruity' },
	{ id: 'floral', label: 'Floral' },
	{ id: 'herbal', label: 'Herbal' }
] as const;

export type Taste = (typeof TASTES)[number]['id'];
/** Each taste from 0 (none) to 1 (as much as a drink gets). */
export type TasteShape = Record<Taste, number>;

/** Alcohol by volume (percent), then how much of each taste one ounce, or one piece, brings. */
type Note = [abv: number, sweet: number, sour: number, bitter: number, fruity: number, floral: number, herbal: number];

const NOTES: Record<string, Note> = {
	gin: [40, 0, 0, 0, 0, 0.1, 0.25],
	vodka: [40, 0, 0, 0, 0, 0, 0],
	'white-rum': [40, 0.08, 0, 0, 0.03, 0, 0],
	'dark-rum': [40, 0.15, 0, 0, 0.05, 0, 0.1],
	tequila: [40, 0.03, 0, 0, 0, 0, 0.15],
	mezcal: [40, 0, 0, 0.05, 0, 0, 0.25],
	bourbon: [45, 0.15, 0, 0, 0, 0, 0.1],
	rye: [45, 0.08, 0, 0, 0, 0, 0.15],
	scotch: [40, 0.05, 0, 0.05, 0, 0, 0.15],
	cognac: [40, 0.1, 0, 0, 0.15, 0.05, 0],
	campari: [25, 0.5, 0, 1, 0.2, 0, 0.1],
	aperol: [11, 0.6, 0, 0.45, 0.4, 0, 0],
	'sweet-vermouth': [16, 0.5, 0, 0.2, 0.1, 0, 0.4],
	'dry-vermouth': [18, 0.05, 0.05, 0.05, 0, 0.1, 0.3],
	'orange-liqueur': [40, 0.7, 0, 0.05, 0.6, 0, 0],
	maraschino: [32, 0.8, 0, 0, 0.4, 0.2, 0],
	'green-chartreuse': [55, 0.5, 0, 0.1, 0, 0.1, 1.2],
	'coffee-liqueur': [20, 1, 0, 0.3, 0, 0, 0],
	amaretto: [24, 1, 0, 0.05, 0.2, 0, 0],
	elderflower: [20, 0.7, 0, 0, 0.2, 1.2, 0],
	absinthe: [60, 0, 0, 0.1, 0, 0, 1.5],
	'sparkling-wine': [12, 0.05, 0.15, 0, 0.2, 0.1, 0],
	soda: [0, 0, 0, 0, 0, 0, 0],
	tonic: [0, 0.15, 0, 0.2, 0, 0, 0],
	'ginger-beer': [0, 0.25, 0, 0, 0, 0, 0.25],
	cola: [0, 0.3, 0, 0, 0, 0, 0.05],
	lime: [0, 0, 1.2, 0, 0.05, 0, 0],
	lemon: [0, 0, 1.1, 0, 0.1, 0, 0],
	'orange-juice': [0, 0.25, 0.15, 0, 0.4, 0, 0],
	grapefruit: [0, 0.05, 0.4, 0.2, 0.4, 0, 0],
	pineapple: [0, 0.35, 0.2, 0, 0.6, 0, 0],
	cranberry: [0, 0.1, 0.4, 0, 0.4, 0, 0],
	simple: [0, 1.2, 0, 0, 0, 0, 0],
	honey: [0, 1.2, 0, 0, 0, 0.3, 0],
	agave: [0, 1.4, 0, 0, 0, 0, 0],
	grenadine: [0, 1, 0, 0, 0.5, 0, 0],
	orgeat: [0, 1, 0, 0, 0, 0.2, 0],
	'mint-syrup': [0, 1.2, 0, 0, 0, 0, 0.8],
	'lemon-syrup': [0, 1.2, 0.3, 0, 0.4, 0, 0],
	'blackcurrant-syrup': [0, 1.1, 0.2, 0, 1, 0, 0],
	'raspberry-syrup': [0, 1.1, 0.1, 0, 1, 0, 0],
	'peach-syrup': [0, 1.2, 0, 0, 0.9, 0.1, 0],
	'strawberry-syrup': [0, 1.2, 0, 0, 1, 0, 0],
	angostura: [45, 0, 0, 8, 0, 0, 8],
	'orange-bitters': [45, 0, 0, 5, 3, 0, 0],
	peychauds: [35, 0, 0, 5, 0, 3, 3],
	// Pieces, not ounces.
	mint: [0, 0, 0, 0, 0, 0, 0.08],
	cucumber: [0, 0, 0, 0, 0, 0.1, 0.05],
	olives: [0, 0, 0, 0, 0, 0, 0],
	'egg-white': [0, 0, 0, 0, 0, 0, 0],
	cream: [0, 0.2, 0, 0, 0, 0, 0],
	'coconut-cream': [0, 0.5, 0, 0, 0.2, 0, 0],
	espresso: [0, 0, 0, 0.8, 0, 0, 0]
};

/** For the bar's own ingredients: a fair guess from the shelf they sit on. */
const BY_CATEGORY: Record<Category, Note> = {
	spirit: [40, 0.05, 0, 0, 0, 0, 0.1],
	liqueur: [25, 0.8, 0, 0.1, 0.2, 0.1, 0.1],
	wine: [12, 0.1, 0.15, 0, 0.2, 0.05, 0],
	mixer: [0, 0.2, 0, 0, 0, 0, 0],
	juice: [0, 0.2, 0.5, 0, 0.4, 0, 0],
	syrup: [0, 1.1, 0, 0, 0.1, 0, 0],
	bitters: [45, 0, 0, 6, 0, 0, 4],
	fresh: [0, 0, 0, 0, 0, 0, 0.05]
};

/** How much ice melts into the drink, as a share of what went in. */
function meltOf(method: string): number {
	const m = method.toLowerCase();
	if (/shake|shaken/.test(m)) return 0.28;
	if (/stir/.test(m)) return 0.22;
	if (/blend/.test(m)) return 0.35;
	return 0.1;
}

const ML_PER_OZ = 30;

/**
 * Alcohol by volume after ice, as a whole percent, and the shape of its taste.
 * Optional ingredients are left out: they are a garnish or a touch, not the drink.
 */
export function tasteOf(
	ingredients: RecipeIngredient[],
	method: string,
	byId: Map<string, Ingredient>
): { abv: number; taste: TasteShape } {
	let liquid = 0;
	let alcohol = 0;
	const sum = [0, 0, 0, 0, 0, 0];
	for (const ri of ingredients) {
		if (ri.optional) continue;
		const ing = byId.get(ri.id);
		const note = NOTES[ri.id] ?? (ing ? BY_CATEGORY[ing.category] : null);
		const use = usage(ri.amount, ing?.category);
		if (!note || !use) continue;
		const amount = use.unit === 'each' ? use.n : use.n / ML_PER_OZ;
		if (use.unit !== 'each') {
			liquid += amount;
			alcohol += (amount * note[0]) / 100;
		}
		for (let i = 0; i < 6; i++) sum[i] += amount * note[i + 1];
	}
	const abv = liquid > 0 ? Math.round((alcohol / (liquid * (1 + meltOf(method)))) * 100) : 0;
	// Gentle curve: a little of a taste shows, a lot of it fills the axis but never overflows.
	const scale = (x: number) => Math.round((1 - Math.exp(-x / 0.7)) * 20) / 20;
	const taste = Object.fromEntries(TASTES.map((t, i) => [t.id, scale(sum[i])])) as TasteShape;
	return { abv, taste };
}

/** Five steps of strength, for the meter on the menu. */
export const STRENGTHS = ['Light', 'Easy', 'Medium', 'Strong', 'Very strong'] as const;

/** 1 to 5, for the meter. Zero-proof drinks are 0. */
export function strengthOf(abv: number): number {
	if (abv <= 0) return 0;
	if (abv < 8) return 1;
	if (abv < 14) return 2;
	if (abv < 20) return 3;
	if (abv < 26) return 4;
	return 5;
}

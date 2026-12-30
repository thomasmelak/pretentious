import type { CoreState, Ingredient, Op } from './types.ts';

/**
 * What the ingredient popup asks for, as typed. One size serves both the count and the
 * price: liquids are counted in bottles of that size, everything else in pieces.
 */
export interface StockForm {
	unit: 'ml' | 'each';
	/** Millilitres in a bottle, or pieces in a pack. */
	size: string;
	/** Bottles or pieces left. Empty means not counted. */
	count: string;
	/** Paid for one bottle or pack. Empty means no price. */
	price: string;
}

const tidy = (n: number) => String(Math.round(n * 100) / 100);

/** A number as people type it: "12.5", "12,5". Null when it is not one, or is below zero. */
export function readNumber(text: string): number | null {
	const t = String(text ?? '').trim().replace(',', '.');
	const n = Number(t);
	return t && Number.isFinite(n) && n >= 0 ? n : null;
}

export function usualSize(category: Ingredient['category'], unit: StockForm['unit']): string {
	if (unit === 'each') return '1';
	if (category === 'wine') return '750';
	return category === 'spirit' || category === 'liqueur' ? '700' : '1000';
}

export function stockForm(core: CoreState, item: Pick<Ingredient, 'id' | 'category'>): StockForm {
	const cost = core.costs?.[item.id];
	const level = core.levels?.[item.id];
	const unit = cost?.unit ?? level?.unit ?? (item.category === 'fresh' ? 'each' : 'ml');
	// Counted before bottle sizes were kept: one full restock is taken as the bottle.
	const size =
		cost?.size ??
		(level?.unit === 'ml' && unit === 'ml' ? (level.size ?? level.full) : Number(usualSize(item.category, unit)));
	const count = level?.unit === unit ? tidy(Math.max(0, level.left) / (unit === 'each' ? 1 : size)) : '';
	return { unit, size: String(size), count, price: cost ? String(cost.price) : '' };
}

/** How many bottles or pieces a full restock holds, when the ingredient is counted. */
export function fullCount(core: CoreState, id: string, form: StockForm, start: StockForm): number | null {
	const level = core.levels?.[id];
	if (!level || level.unit !== form.unit || start.unit !== form.unit) return null;
	return Number(tidy(level.full / (form.unit === 'each' ? 1 : Number(start.size))));
}

/**
 * The changes that turn what is saved into what the form says, and nothing for the parts
 * left alone. Throws, in words for the person, when a number does not read.
 */
export function stockOps(core: CoreState, id: string, form: StockForm, start: StockForm): Op[] {
	const ops: Op[] = [];
	const cost = core.costs?.[id];
	const level = core.levels?.[id];
	const each = form.unit === 'each';
	const priced = form.price.trim() !== '';
	const counted = form.count.trim() !== '';
	const resized = form.unit !== start.unit || form.size.trim() !== start.size;

	const size = readNumber(form.size);
	if (!size && (priced || (counted && !each))) {
		throw new Error(each ? 'Say how many pieces the price buys.' : 'Say how many ml a bottle holds.');
	}

	if (!priced && cost) ops.push({ type: 'cost.clear', id });
	if (priced && (resized || form.price.trim() !== start.price)) {
		const price = readNumber(form.price);
		if (price === null) throw new Error('That price does not read as a number.');
		ops.push({ type: 'cost.set', id, price, size: size!, unit: form.unit });
	}

	if (!counted && level && start.count !== '') ops.push({ type: 'level.clear', id });
	const recounted = form.count.trim() !== start.count;
	if (counted && (recounted || form.unit !== start.unit || (resized && !each))) {
		const count = readNumber(form.count);
		if (count === null) throw new Error('That count does not read as a number.');
		const per = each ? 1 : size!;
		const known = level && level.unit === form.unit && start.unit === form.unit ? level : null;
		// A corrected bottle size keeps the number of bottles and changes what they hold.
		const scale = each ? 1 : size! / Number(start.size);
		const left = known && !recounted ? known.left * scale : count * per;
		const full = Math.max(known ? known.full * scale : 0, left) || per;
		ops.push({ type: 'level.set', id, unit: form.unit, full, left, ...(each ? {} : { size: size! }) });
		// A delivery puts it back on the shelf.
		if (left > (known?.left ?? 0) && recounted && !core.stock.includes(id)) {
			ops.push({ type: 'stock.set', ids: [id], inStock: true });
		}
	}
	return ops;
}

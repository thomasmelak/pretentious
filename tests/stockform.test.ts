import { describe, expect, it } from 'vitest';
import { applyOp } from '../src/lib/shared/reducer.ts';
import { stockForm, stockOps, type StockForm } from '../src/lib/shared/stockform.ts';
import type { CoreState, Op } from '../src/lib/shared/types.ts';

const base = (more: Partial<CoreState> = {}): CoreState => ({
	currency: 'ETB', stock: [], customIngredients: [], customRecipes: [], events: [], activeEventId: null, ...more
});
const gin = { id: 'gin', category: 'spirit' as const };
const lime = { id: 'lime', category: 'fresh' as const };

function save(core: CoreState, item: typeof gin | typeof lime, change: Partial<StockForm>) {
	const start = stockForm(core, item);
	const ops = stockOps(core, item.id, { ...start, ...change }, start);
	return { ops, core: ops.reduce((c: CoreState, op: Op) => applyOp(c, op), core) };
}

describe('ingredient popup', () => {
	it('changes nothing when nothing was touched', () => {
		const core = base({
			levels: { gin: { unit: 'ml', full: 2100, left: 1333 } },
			costs: { gin: { price: 900, size: 700, unit: 'ml' } }
		});
		expect(save(core, gin, {}).ops).toEqual([]);
		expect(save(base(), gin, {}).ops).toEqual([]);
	});

	it('saves a price without starting a count', () => {
		const { ops } = save(base(), gin, { price: '1200,50' });
		expect(ops).toEqual([{ type: 'cost.set', id: 'gin', price: 1200.5, size: 700, unit: 'ml' }]);
	});

	it('counts bottles in ml, and puts a delivery in stock', () => {
		const { core } = save(base(), gin, { count: '6' });
		expect(core.levels?.gin).toEqual({ unit: 'ml', full: 4200, left: 4200, size: 700 });
		expect(core.stock).toContain('gin');
		const after = save(core, gin, { count: '2.5' }).core;
		expect(after.levels?.gin).toEqual({ unit: 'ml', full: 4200, left: 1750, size: 700 });
		expect(stockForm(after, gin)).toMatchObject({ size: '700', count: '2.5' });
	});

	it('keeps the restock size when less is left, and grows it when more arrives', () => {
		const core = base({
			stock: ['gin'],
			levels: { gin: { unit: 'ml', full: 4200, left: 4200 } },
			costs: { gin: { price: 900, size: 700, unit: 'ml' } }
		});
		expect(save(core, gin, { count: '3' }).core.levels?.gin).toEqual({ unit: 'ml', full: 4200, left: 2100, size: 700 });
		expect(save(core, gin, { count: '8' }).core.levels?.gin).toEqual({ unit: 'ml', full: 5600, left: 5600, size: 700 });
		expect(save(core, gin, { size: '1000' }).core.levels?.gin).toEqual({ unit: 'ml', full: 6000, left: 6000, size: 1000 });
	});

	it('counts pieces one by one, apart from the pack they are bought in', () => {
		const { core } = save(base(), lime, { count: '40', price: '240', size: '24' });
		expect(core.levels?.lime).toEqual({ unit: 'each', full: 40, left: 40 });
		expect(core.costs?.lime).toEqual({ price: 240, size: 24, unit: 'each' });
	});

	it('stops counting and drops the price when they are emptied', () => {
		const core = base({
			levels: { gin: { unit: 'ml', full: 700, left: 100 } },
			costs: { gin: { price: 900, size: 700, unit: 'ml' } }
		});
		const after = save(core, gin, { count: '', price: '' }).core;
		expect(after.levels?.gin).toBeUndefined();
		expect(after.costs?.gin).toBeUndefined();
	});

	it('asks for a size and refuses words', () => {
		expect(() => save(base(), gin, { price: '900', size: '' })).toThrow(/ml/);
		expect(() => save(base(), gin, { count: 'some' })).toThrow(/count/);
	});
});

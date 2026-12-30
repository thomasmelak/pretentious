import { expect, test } from 'vitest';
import { emptyCore, publicMenu } from '../src/lib/shared/logic.ts';
import { inkBox, inkOf } from '../src/lib/shared/logo.ts';
import { placeView } from '../src/lib/shared/places.ts';
import { applyOp } from '../src/lib/shared/reducer.ts';

const core = applyOp(emptyCore(), { type: 'event.create', id: 'ev1', name: 'Lake', date: '' });
const px = (...pixels: number[][]) => new Uint8ClampedArray(pixels.flat());
const [CLEAR, BLACK, WHITE, RED] = [[0, 0, 0, 0], [0, 0, 0, 255], [255, 255, 255, 255], [255, 40, 40, 255]];

test('guests get the live event logo, and it can be taken away', () => {
	expect(publicMenu(core).event).not.toHaveProperty('logo');
	const logo = { id: 'pic', w: 300, h: 100, ink: 'light' as const };
	const withLogo = applyOp(core, { type: 'event.logo', id: 'ev1', logo });
	expect(publicMenu(withLogo).event?.logo).toEqual(logo);
	const without = applyOp(withLogo, { type: 'event.logo', id: 'ev1', logo: null });
	expect(publicMenu(without).event).not.toHaveProperty('logo');
});

test('a logo without a real size is refused', () => {
	expect(() => applyOp(core, { type: 'event.logo', id: 'ev1', logo: { id: 'pic', w: 0, h: 10 } })).toThrow();
});

test('a logo needs a backing only when it is clear around dark or light ink', () => {
	expect(inkOf(px(CLEAR, BLACK, BLACK, WHITE))).toBe('dark');
	expect(inkOf(px(CLEAR, WHITE, WHITE, BLACK))).toBe('light');
	expect(inkOf(px(CLEAR, RED, RED))).toBeUndefined();
	expect(inkOf(px(BLACK, BLACK, WHITE, WHITE))).toBeUndefined();
});

test('empty edges are found', () => {
	expect(inkBox(px(CLEAR, CLEAR, CLEAR, CLEAR, RED, CLEAR), 3)).toEqual({ x: 1, y: 1, w: 1, h: 1 });
	expect(inkBox(px(CLEAR, CLEAR), 2)).toBeNull();
});

test('the line under the logo reaches the menu and the queue, and clears', () => {
	const set = applyOp(core, { type: 'event.byline', id: 'ev1', byline: '  Elixirs by us ' });
	expect(publicMenu(set).event?.byline).toBe('Elixirs by us');
	const place = { id: 'p1', eventId: 'ev1', number: 1, at: '', status: 'waiting' as const };
	expect(placeView(place, 0, set).byline).toBe('Elixirs by us');
	expect(applyOp(set, { type: 'event.byline', id: 'ev1', byline: ' ' }).events[0]).not.toHaveProperty('byline');
});

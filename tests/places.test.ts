import { expect, test } from 'vitest';
import { checkCode, signCode } from '../src/lib/shared/guest.ts';
import { emptyCore, orderNumbers, queue } from '../src/lib/shared/logic.ts';
import { orderFor, placeAlert, placesIn, placeText, placeView } from '../src/lib/shared/places.ts';
import { applyOp } from '../src/lib/shared/reducer.ts';
import type { Op, Order, Place } from '../src/lib/shared/types.ts';

const run = (ops: Op[], start = emptyCore()) => ops.reduce(applyOp, start);
const core = run([
	{ type: 'event.create', id: 'ev1', name: 'Lake', date: '' },
	{ type: 'event.guestMode', id: 'ev1', mode: 'order' }
]);
const place = (number: number, more: Partial<Place> = {}): Place => ({
	id: `p${number}`,
	eventId: 'ev1',
	number,
	at: '2027-01-02T12:00:00.000Z',
	status: 'waiting',
	...more
});

test('a code printed for ordering still works once the event only keeps a queue', async () => {
	const code = await signCode('s', core.events[0], '');
	expect(await checkCode('s', core, code)).not.toHaveProperty('queue');
	const queue = run([{ type: 'event.guestMode', id: 'ev1', mode: 'queue' }], core);
	expect(await checkCode('s', queue, code)).toMatchObject({ ok: true, queue: true });
	const off = run([{ type: 'event.guestMode', id: 'ev1', mode: 'off' }], queue);
	expect((await checkCode('s', off, code)).ok).toBe(false);
	expect(off.events[0].queueOnly).toBeUndefined();
});

test('the queue runs in number order', () => {
	const all = [place(3), place(1, { status: 'called' }), place(2), place(4, { eventId: 'other' })];
	expect(placesIn(all, 'ev1', 'waiting').map((p) => p.number)).toEqual([2, 3]);
});

test('a guest is told when they are nearly up and when it is their turn', () => {
	expect(placeAlert(placeView(place(9), 3, core))).toBeNull();
	expect(placeAlert(placeView(place(9), 2, core))?.tag).toBe('place-p9-nearly');
	expect(placeText(placeView(place(9), 1, core))).toContain('1 person ahead');
	expect(placeText(placeView(place(9), 0, core))).toContain('You are next');
	expect(placeAlert(placeView(place(9, { status: 'called' }), 0, core))?.title).toBe('Number 9, it is your turn');
	expect(placeAlert(placeView(place(9, { status: 'served' }), 0, core))).toBeNull();
	const ended = run([{ type: 'event.activate', id: null }], core);
	expect(placeAlert(placeView(place(9, { status: 'called' }), 0, ended))).toBeNull();
});

const order = (n: number, more: Partial<Order> = {}): Order => ({
	id: `p${n}-1`,
	eventId: 'ev1',
	at: `2027-01-02T12:0${n}:00.000Z`,
	lines: [{ recipeId: 'negroni', name: 'Negroni', price: 700, qty: 2 }],
	total: 1400,
	payment: 'cash',
	voided: false,
	status: 'pending',
	guest: { table: '', place: { id: `p${n}`, number: n } },
	...more
});

test('only a called guest can order, and only while the event keeps a queue', () => {
	const queueing = run([{ type: 'event.guestMode', id: 'ev1', mode: 'queue' }, { type: 'event.activate', id: 'ev1' }], core);
	const called = place(5, { status: 'called' });
	expect(placeView(place(5), 0, queueing).choose).toBeUndefined();
	expect(placeView(called, 0, queueing).choose).toBe(true);
	expect(placeView(called, 0, core).choose).toBeUndefined();
	expect(placeView(called, 0, queueing, order(5)).choose).toBeUndefined();
	expect(placeView(place(5, { status: 'skipped' }), 0, queueing).choose).toBeUndefined();
});

test('a called guest reads what to do next at every step', () => {
	const called = place(5, { status: 'called' });
	const view = (more: Partial<Order>) => placeView(called, 0, core, order(5, more));
	expect(placeText(view({}))).toContain('pay');
	expect(placeAlert(view({}))).toBeNull();
	expect(placeText(view({ status: 'waiting' }))).toContain('making');
	expect(placeAlert(view({ status: 'ready' }))?.tag).toBe('place-p5-ready');
});

test('a voided or served order leaves the guest free to order', () => {
	expect(orderFor([order(5, { voided: true })], 'p5')).toBeUndefined();
	expect(orderFor([order(5, { status: 'served' }), order(5, { id: 'p5-2' })], 'p5')?.id).toBe('p5-2');
});

test('called guests keep their queue number, and paying later never jumps the line', () => {
	const till = order(1, { id: 'till', guest: undefined });
	const numbers = orderNumbers([order(7), till]);
	expect([numbers.get('p7-1'), numbers.get('till')]).toEqual([7, 1]);
	const early = order(2, { status: 'waiting', queuedAt: '2027-01-02T12:20:00.000Z' });
	const later = order(3, { status: 'waiting', queuedAt: '2027-01-02T12:10:00.000Z' });
	expect(queue([early, later], 'ev1').map((o) => o.id)).toEqual(['p3-1', 'p2-1']);
});

import { expect, test } from 'vitest';
import { checkCode, signCode } from '../src/lib/shared/guest.ts';
import { emptyCore } from '../src/lib/shared/logic.ts';
import { placeAlert, placesIn, placeText, placeView } from '../src/lib/shared/places.ts';
import { applyOp } from '../src/lib/shared/reducer.ts';
import type { Op, Place } from '../src/lib/shared/types.ts';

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

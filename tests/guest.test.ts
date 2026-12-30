import { expect, test } from 'vitest';
import {
	alertText,
	b64url,
	buildGuestOrder,
	checkCode,
	cleanName,
	fromB64url,
	GUEST_LIMITS,
	guestView,
	holdUntil,
	paysFirst,
	readCode,
	queueIsOpen,
	signCode,
	whoFor
} from '../src/lib/shared/guest.ts';
import { emptyCore, totals } from '../src/lib/shared/logic.ts';
import { applyOp } from '../src/lib/shared/reducer.ts';
import type { CoreState, GuestOrderInput, Op } from '../src/lib/shared/types.ts';
import { pushEndpointAllowed, vapidHeader } from '../worker/push.ts';

const SECRET = 'test-secret';
const run = (ops: Op[], start: CoreState = emptyCore()) => ops.reduce(applyOp, start);

/** A live event with guest ordering on and a Negroni on the menu, all in stock. */
function bar(extra: Op[] = []): CoreState {
	let core = run([
		{ type: 'event.create', id: 'ev1', name: 'Gallery opening', date: '' },
		{ type: 'event.activate', id: 'ev1' },
		{ type: 'event.guestOrders', id: 'ev1', on: true }
	]);
	const negroni = core.events[0];
	core = run([{ type: 'stock.set', ids: ['gin', 'campari', 'sweet-vermouth', 'orange'], inStock: true }], core);
	core = run([{ type: 'menu.add', eventId: negroni.id, items: [{ recipeId: 'negroni', price: 12 }] }], core);
	return run(extra, core);
}

const input = (code: string, qty = 1): GuestOrderInput => ({
	code,
	payment: 'cash',
	lines: [{ recipeId: 'negroni', qty }],
	device: 'abcdefghijklmnopqrstuvwx'
});

test('a signed table code works only for its live event', async () => {
	const core = bar();
	const code = await signCode(SECRET, core.events[0], 'Table 4');
	expect(readCode(code)?.table).toBe('Table 4');
	expect(await checkCode(SECRET, core, code)).toEqual({ ok: true, table: 'Table 4', holdMinutes: 30 });

	// Signed with another secret, or changed by hand.
	expect((await checkCode('other', core, code)).ok).toBe(false);
	const [e, v, , sig] = code.split('.');
	const forged = `${e}.${v}.${b64url(new TextEncoder().encode('Table 9'))}.${sig}`;
	expect((await checkCode(SECRET, core, forged)).ok).toBe(false);
	expect((await checkCode(SECRET, core, 'nonsense')).ok).toBe(false);

	// The event ends, guest ordering is switched off, or the codes are retired.
	expect((await checkCode(SECRET, run([{ type: 'event.activate', id: null }], core), code)).ok).toBe(false);
	expect((await checkCode(SECRET, run([{ type: 'event.guestOrders', id: 'ev1', on: false }], core), code)).ok).toBe(false);
	const retired = run([{ type: 'event.retireCodes', id: 'ev1' }], core);
	expect(await checkCode(SECRET, retired, code)).toEqual({
		ok: false,
		reason: 'This code has been retired. Ask for a fresh one.'
	});
	const fresh = await signCode(SECRET, retired.events[0], 'Table 4');
	expect((await checkCode(SECRET, retired, fresh)).ok).toBe(true);
});

test('guest orders wait for staff unless the event accepts them straight away', () => {
	const order = buildGuestOrder(bar(), { ...input('x'), name: 'Sam <script>' }, 'Table 4', 'o1', '2026-12-15T20:00:00Z');
	expect(order.status).toBe('pending');
	expect(order.guest).toEqual({ table: 'Table 4', name: 'Sam script' });
	expect(order.total).toBe(12);
	expect(whoFor(order)).toBe('Table 4 · Sam script');

	const autoCore = bar([{ type: 'event.autoAccept', id: 'ev1', on: true }]);
	expect(buildGuestOrder(autoCore, input('x'), 'Table 4', 'o2', '2026-12-15T20:00:00Z').status).toBe('waiting');
	// Collected at the bar: always held until the guest pays, whatever the setting.
	const pickup = buildGuestOrder(autoCore, input('x'), '', 'o3', '2026-12-15T20:00:00Z');
	expect(pickup.status).toBe('pending');
	expect(paysFirst(pickup)).toBe(true);
	expect(whoFor(pickup)).toBe('Bar pickup');
});

test('a pickup order is held for the event hold time, then shows as expired', () => {
	const core = bar();
	const order = buildGuestOrder(core, input('x'), '', 'a', '2026-12-15T20:00:00.000Z');
	expect(guestView(order, [order], core).holdUntil).toBe('2026-12-15T20:30:00.000Z');
	const longer = run([{ type: 'event.holdMinutes', id: 'ev1', minutes: 45 }], core);
	expect(holdUntil(order, longer.events[0])).toBe('2026-12-15T20:45:00.000Z');
	expect(() => run([{ type: 'event.holdMinutes', id: 'ev1', minutes: 2 }], core)).toThrow();
	const expired = guestView({ ...order, voided: true, expired: true }, [order], core);
	expect(expired).toMatchObject({ expired: true, declined: true });
	expect(expired.holdUntil).toBeUndefined();
	expect(alertText(expired)).toBeNull();
	// Table orders are not held for payment.
	const table = buildGuestOrder(core, input('x'), 'Table 1', 'b', '2026-12-15T20:00:00.000Z');
	expect(guestView(table, [table], core).holdUntil).toBeUndefined();
});

test('a guest order is capped and priced by the bar, not the phone', () => {
	expect(() => buildGuestOrder(bar(), input('x', GUEST_LIMITS.drinksPerOrder + 1), '', 'o', 'now')).toThrow();
	expect(() =>
		buildGuestOrder(bar(), { ...input('x'), lines: [{ recipeId: 'martini', qty: 1 }] }, '', 'o', 'now')
	).toThrow();
	const open = buildGuestOrder(bar([{ type: 'event.openBar', id: 'ev1', open: true }]), input('x'), '', 'o', 'now');
	expect(open.payment).toBe('open');
	expect(open.total).toBe(0);
});

test('orders not yet accepted stay out of the takings', () => {
	const core = bar();
	const pending = buildGuestOrder(core, input('x', 2), 'Table 1', 'a', '2026-12-15T20:00:00Z');
	const accepted = { ...buildGuestOrder(core, input('x'), 'Table 2', 'b', '2026-12-15T20:01:00Z'), status: 'waiting' as const };
	expect(totals([pending, accepted])).toMatchObject({ cash: 12, orders: 1, drinks: 1 });
});

test('a guest sees their order number and plain news', () => {
	const core = bar();
	const first = buildGuestOrder(core, input('x'), 'Table 1', 'a', '2026-12-15T20:00:00Z');
	const second = buildGuestOrder(core, input('x'), 'Table 2', 'b', '2026-12-15T20:01:00Z');
	const view = guestView({ ...second, status: 'ready' }, [first, second], core);
	expect(view).toMatchObject({ number: 2, status: 'ready', table: 'Table 2', event: 'Gallery opening', declined: false });
	expect(alertText(view)).toEqual({ title: 'Order 2 is ready', body: 'On its way to Table 2.' });
	expect(alertText({ ...view, table: '' })?.body).toBe('Collect it at the bar.');
	expect(alertText({ ...view, declined: true })?.title).toBe('Order 2 was not accepted');
	expect(alertText({ ...view, status: 'waiting' })).toBeNull();
});

test('names keep letters and drop anything link-like', () => {
	expect(cleanName('  Zoë   O’Brien ')).toBe('Zoë O’Brien');
	expect(cleanName('http://spam.example/x')).toBe('httpspam.examplex');
	expect(cleanName('x'.repeat(80))).toHaveLength(24);
});

test('push alerts go only to browser push services', () => {
	expect(pushEndpointAllowed('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
	expect(pushEndpointAllowed('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true);
	expect(pushEndpointAllowed('https://web.push.apple.com/abc')).toBe(true);
	expect(pushEndpointAllowed('https://wns2-par02p.notify.windows.com/w/?token=abc')).toBe(true);
	expect(pushEndpointAllowed('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
	expect(pushEndpointAllowed('https://evil.example/fcm.googleapis.com')).toBe(false);
	expect(pushEndpointAllowed('https://fcm.googleapis.com.evil.example/x')).toBe(false);
	expect(pushEndpointAllowed('https://fcm.googleapis.com:8443/x')).toBe(false);
});

test('the push signature verifies with the public key', async () => {
	const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
	const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)));
	const privateKey = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d!;
	const header = await vapidHeader({ publicKey, privateKey }, 'https://fcm.googleapis.com/fcm/send/abc', 'https://bar.example');
	const match = header.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
	expect(match[4]).toBe(publicKey);
	const claims = JSON.parse(new TextDecoder().decode(fromB64url(match[2])));
	expect(claims.aud).toBe('https://fcm.googleapis.com');
	expect(claims.sub).toBe('https://bar.example');
	const ok = await crypto.subtle.verify(
		{ name: 'ECDSA', hash: 'SHA-256' },
		pair.publicKey,
		fromB64url(match[3]) as Uint8Array<ArrayBuffer>,
		new TextEncoder().encode(`${match[1]}.${match[2]}`)
	);
	expect(ok).toBe(true);
});

test('the public menu lets guests join the queue, but never order', () => {
	const setup = [
		{ type: 'event.create', id: 'lake', name: 'Lake', date: '2026-12-31' },
		{ type: 'event.activate', id: 'lake' }
	] satisfies Op[];
	const on = (mode: 'off' | 'queue' | 'order') =>
		([...setup, { type: 'event.guestMode', id: 'lake', mode }] satisfies Op[]).reduce(
			(core: CoreState, op) => applyOp(core, op),
			emptyCore()
		);
	expect(queueIsOpen(on('queue'))).toBe(true);
	expect(queueIsOpen(on('order'))).toBe(false);
	expect(queueIsOpen(on('off'))).toBe(false);
	expect(queueIsOpen(emptyCore())).toBe(false);
});

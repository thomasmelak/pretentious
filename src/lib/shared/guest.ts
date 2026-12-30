/**
 * Guests ordering from their own phones, without an account.
 *
 * A guest can only order with a table code: a link the bar prints as a QR code, signed by
 * the server, that names one event and one table. It stops working when the event ends,
 * when guest ordering is switched off, or when the bar retires its codes. On top of that
 * the server limits how much one phone and one network can order (see GUEST_LIMITS), and
 * by default staff accept each guest order before it reaches the bartender.
 */
import { activeEvent, buildOrder, listNames, menuRows, orderNumbers } from './logic.ts';
import type { BarEvent, CoreState, GuestOrderInput, GuestOrderView, Order, Ordering } from './types.ts';

export const GUEST_LIMITS = {
	/** Drinks in one guest order. Bigger rounds are ordered at the bar. */
	drinksPerOrder: 6,
	/** Orders one phone can have open (not yet served) at a time. */
	openPerDevice: 2,
	/** Orders one table can have open at a time. */
	openPerTable: 6,
	/** Orders in WINDOW_MINUTES from one phone. */
	perDevice: 4,
	/**
	 * Attempts in WINDOW_MINUTES from one network address. Generous: a crowd can share one
	 * wifi, and mobile networks put many phones behind one address.
	 */
	perNetwork: 60,
	/** Orders in WINDOW_MINUTES on one table code, wherever they come from. */
	perCode: 12,
	/**
	 * Orders in WINDOW_MINUTES on a bar-wide code (no table), which the whole crowd shares.
	 * Only a guard against a flood: the per-phone limits do the everyday work.
	 */
	perBarCode: 150,
	windowMinutes: 10
};

/** Minutes a guest has to come and pay for an order they collect, unless the event says otherwise. */
export const HOLD_MINUTES = 30;

export const holdMinutes = (event: Pick<BarEvent, 'holdMinutes'> | undefined) => event?.holdMinutes ?? HOLD_MINUTES;

/**
 * Drinks collected at the bar are made only once the guest is there and has paid: the order
 * holds their place until then. Table orders are made once staff accept them.
 */
export const paysFirst = (order: Pick<Order, 'guest'>) => Boolean(order.guest && !order.guest.table);

/** When an unpaid pickup order expires. */
export const holdUntil = (order: Order, event: Pick<BarEvent, 'holdMinutes'> | undefined) =>
	new Date(new Date(order.at).getTime() + holdMinutes(event) * 60_000).toISOString();

/** Longest name a guest can give for their order. */
export const NAME_MAX = 24;
/** Longest table label. */
export const TABLE_MAX = 24;

const encoder = new TextEncoder();

export function b64url(bytes: Uint8Array): string {
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(text: string): Uint8Array {
	const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmac(secret: string, message: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
	// 128 bits is plenty for a code that only works during one event.
	return b64url(sig.slice(0, 16));
}

export const cleanTable = (label: unknown) =>
	String(label ?? '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, TABLE_MAX);

/** Sign a table code: event id, code version, table label and a signature. */
export async function signCode(secret: string, event: BarEvent, table: string): Promise<string> {
	const body = `${event.id}.${event.codeVersion ?? 0}.${b64url(encoder.encode(cleanTable(table)))}`;
	return `${body}.${await hmac(secret, `table:${body}`)}`;
}

/**
 * Whether anyone who opens the public menu can take a number, without scanning a code. Only
 * while guests just hold a place in the queue: ordering stays with the codes the bar prints.
 */
export function queueIsOpen(core: CoreState): boolean {
	const event = activeEvent(core);
	return Boolean(event?.guestOrders && event.queueOnly);
}

/** Read a table code without checking it, so the menu can show the table straight away. */
export function readCode(code: string): { eventId: string; version: number; table: string } | null {
	const parts = String(code ?? '').split('.');
	if (parts.length !== 4) return null;
	const [eventId, version, table] = parts;
	try {
		return { eventId, version: Number(version), table: new TextDecoder().decode(fromB64url(table)) };
	} catch {
		return null;
	}
}

/** Check a table code against the bar as it is now. */
export async function checkCode(secret: string, core: CoreState, code: string): Promise<Ordering> {
	const parts = String(code ?? '').split('.');
	const read = readCode(code);
	if (!read || code.length > 300) return { ok: false, reason: 'This code is not one of ours.' };
	const expected = await hmac(secret, `table:${parts.slice(0, 3).join('.')}`);
	if (!same(expected, parts[3])) return { ok: false, reason: 'This code is not one of ours.' };
	const event = activeEvent(core);
	if (!event || event.id !== read.eventId) {
		return { ok: false, reason: 'This code belongs to an event that is not on tonight.' };
	}
	if (!event.guestOrders) return { ok: false, reason: 'Ordering from your phone is off. Order at the bar.' };
	if ((event.codeVersion ?? 0) !== read.version) {
		return { ok: false, reason: 'This code has been retired. Ask for a fresh one.' };
	}
	return {
		ok: true,
		table: cleanTable(read.table),
		holdMinutes: holdMinutes(event),
		...(event.queueOnly ? { queue: true as const } : {})
	};
}

function same(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

export const cleanName = (name: unknown) =>
	String(name ?? '')
		// Letters, numbers, spaces and the punctuation names use. Nothing that could pass for a link.
		.replace(/[^\p{L}\p{N}\p{M} '’.-]/gu, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, NAME_MAX);

/** Price a guest's order from the menu, inside the guest limits. */
export function buildGuestOrder(
	core: CoreState,
	input: Pick<GuestOrderInput, 'payment' | 'lines' | 'name'>,
	table: string,
	id: string,
	at: string
): Order {
	const event = activeEvent(core);
	if (!event) throw new Error('No event is being poured right now.');
	const order = buildOrder(core, { eventId: event.id, payment: input.payment, lines: input.lines }, id, at);
	const off = new Set(menuRows(core, event).filter((r) => !r.available).map((r) => r.recipe.id));
	const gone = order.lines.filter((l) => off.has(l.recipeId)).map((l) => l.name);
	if (gone.length) throw new Error(`Sorry, we just ran out of ${listNames(gone)}. Pick something else.`);
	const drinks = order.lines.reduce((n, l) => n + l.qty, 0);
	if (drinks > GUEST_LIMITS.drinksPerOrder) {
		throw new Error(`Up to ${GUEST_LIMITS.drinksPerOrder} drinks an order, please. Order bigger rounds at the bar.`);
	}
	const name = cleanName(input.name);
	return {
		...order,
		// Drinks collected at the bar always wait for the guest to come and pay.
		status: event.autoAccept && table ? 'waiting' : 'pending',
		guest: { table: cleanTable(table), ...(name ? { name } : {}) }
	};
}

/** An order is open until it is served, declined or cancelled. */
export const isOpen = (o: Order) => !o.voided && o.status !== 'served';

/** What the guest who placed an order may see of it. `eventOrders` numbers it. */
export function guestView(order: Order, eventOrders: Order[], core: CoreState): GuestOrderView {
	const event = core.events.find((e) => e.id === order.eventId);
	const held = order.status === 'pending' && !order.voided && paysFirst(order);
	return {
		id: order.id,
		number: orderNumbers(eventOrders).get(order.id) ?? 0,
		at: order.at,
		status: order.status ?? 'served',
		declined: order.voided,
		...(order.expired ? { expired: true } : {}),
		...(held ? { holdUntil: holdUntil(order, event) } : {}),
		lines: order.lines,
		total: order.total,
		payment: order.payment,
		table: order.guest?.table ?? '',
		...(order.guest?.name ? { name: order.guest.name } : {}),
		...(order.readyAt ? { readyAt: order.readyAt } : {}),
		event: event?.name ?? '',
		currency: core.currency,
		...(core.theme ? { theme: core.theme } : {})
	};
}

/** A short line on where the guest's drinks will be. */
export const whereText = (table: string) => (table ? `to ${table}` : 'at the bar');

/** The alert a guest gets about their order, or null when there is nothing to tell them. */
export function alertText(view: Pick<GuestOrderView, 'number' | 'status' | 'declined' | 'table' | 'expired'>) {
	if (view.expired) return null;
	if (view.declined) {
		return {
			title: `Order ${view.number} was not accepted`,
			body: 'The bar could not take it this time. Ask at the bar.'
		};
	}
	if (view.status === 'ready') {
		return {
			title: `Order ${view.number} is ready`,
			body: view.table ? `On its way to ${view.table}.` : 'Collect it at the bar.'
		};
	}
	return null;
}

/** Where a guest order goes and who for, for staff: "Table 4 · Sam", or "Bar pickup". */
export function whoFor(order: Pick<Order, 'guest'>): string {
	if (!order.guest) return '';
	return [order.guest.table || (order.guest.place ? 'From the queue' : 'Bar pickup'), order.guest.name].filter(Boolean).join(' · ');
}

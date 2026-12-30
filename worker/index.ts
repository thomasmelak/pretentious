/**
 * The Pretentious Peacock API, as a Cloudflare Worker backed by a D1 database.
 *
 * Guests read the live menu without signing in, and with a table code they can order and
 * follow their order (see src/lib/shared/guest.ts). Everything else needs the bar
 * passphrase (the BAR_PIN secret).
 */
import {
	b64url,
	buildGuestOrder,
	checkCode,
	cleanName,
	cleanTable,
	GUEST_LIMITS,
	guestView,
	holdMinutes,
	queueIsOpen,
	signCode
} from '../src/lib/shared/guest.ts';
import { activeEvent, buildOrder, emptyCore, publicMenu } from '../src/lib/shared/logic.ts';
import { NEARLY, orderFor, PLACE_STATUSES, placeView } from '../src/lib/shared/places.ts';
import { LOGO_MAX_BYTES } from '../src/lib/shared/logo.ts';
import { applyOp } from '../src/lib/shared/reducer.ts';
import { ORDER_STATUSES } from '../src/lib/shared/types.ts';
import type {
	CoreState,
	EventLogo,
	GuestOrderInput,
	Op,
	Order,
	OrderInput,
	OrderStatus,
	Ordering,
	Place,
	PlaceInput,
	PlaceOrderInput,
	PlaceStatus,
	PublicMenu
} from '../src/lib/shared/types.ts';
import { pushEndpointAllowed, sendPush, type VapidKeys } from './push.ts';

interface Env {
	DB: D1Database;
	ASSETS?: Fetcher;
	BAR_PIN?: string;
	ALLOWED_ORIGIN?: string;
	/** Signs table codes. Falls back to one made from BAR_PIN, so changing either retires every code. */
	GUEST_SECRET?: string;
	/** Push alerts for guests (npm run vapid-keys makes a pair). Without them guests keep the page open. */
	VAPID_PUBLIC_KEY?: string;
	VAPID_PRIVATE_KEY?: string;
	/** Cloudflare Turnstile, an invisible bot check on guest orders. Off unless both are set. */
	TURNSTILE_SITE_KEY?: string;
	TURNSTILE_SECRET?: string;
}

class HttpError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

const corsHeaders = (env: Env) => ({
	'access-control-allow-origin': env.ALLOWED_ORIGIN || '*',
	'access-control-allow-headers': 'authorization, content-type',
	'access-control-allow-methods': 'GET, POST, OPTIONS',
	'access-control-max-age': '86400',
	vary: 'origin'
});

const json = (env: Env, body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { ...corsHeaders(env), 'content-type': 'application/json', 'cache-control': 'no-store' }
	});

async function sha256(text: string): Promise<Uint8Array> {
	return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Compare via hashes so the check takes the same time whatever was sent. */
async function pinMatches(candidate: string, pin: string): Promise<boolean> {
	const [a, b] = await Promise.all([sha256(candidate), sha256(pin)]);
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
	return diff === 0;
}

async function requireBartender(req: Request, env: Env) {
	if (!env.BAR_PIN) throw new HttpError(503, 'The bar passphrase is not set on the server.');
	const header = req.headers.get('authorization') ?? '';
	const candidate = header.startsWith('Bearer ') ? header.slice(7) : '';
	if (!(await pinMatches(candidate, env.BAR_PIN))) {
		// Slow down guessing.
		await new Promise((resolve) => setTimeout(resolve, 400));
		throw new HttpError(401, 'Wrong passphrase.');
	}
}

async function readCore(env: Env): Promise<{ core: CoreState; exists: boolean }> {
	const row = await env.DB.prepare('SELECT data FROM core WHERE id = 1').first<{ data: string }>();
	return row ? { core: JSON.parse(row.data), exists: true } : { core: emptyCore(), exists: false };
}

/** Apply an action, retrying if another bartender wrote first. */
async function writeOp(env: Env, op: Op): Promise<CoreState> {
	for (let attempt = 0; attempt < 8; attempt++) {
		const { core, exists } = await readCore(env);
		let next: CoreState;
		try {
			next = applyOp(core, op);
		} catch (err) {
			throw new HttpError(400, err instanceof Error ? err.message : 'That did not work.');
		}
		const data = JSON.stringify(next);
		// Only write if nobody else has since: the update matches on the revision we read,
		// and the first-ever insert is ignored if a row already appeared.
		const result = exists
			? await env.DB.prepare('UPDATE core SET rev = ?, data = ? WHERE id = 1 AND rev = ?')
					.bind(next.rev, data, core.rev)
					.run()
			: await env.DB.prepare('INSERT OR IGNORE INTO core (id, rev, data) VALUES (1, ?, ?)')
					.bind(next.rev, data)
					.run();
		if (result.meta.changes === 1) {
			if (op.type === 'event.logo' || op.type === 'event.delete') {
				const old = core.events.find((e) => e.id === op.id)?.logo?.id;
				if (old) await env.DB.prepare('DELETE FROM event_logos WHERE id = ?').bind(old).run();
			}
			if (op.type === 'event.delete') {
				await env.DB.batch([
					env.DB.prepare('DELETE FROM push_subs WHERE order_id IN (SELECT id FROM orders WHERE event_id = ?)').bind(op.id),
					env.DB.prepare('DELETE FROM orders WHERE event_id = ?').bind(op.id),
					env.DB.prepare('DELETE FROM push_subs WHERE order_id IN (SELECT id FROM places WHERE event_id = ?)').bind(op.id),
					env.DB.prepare('DELETE FROM places WHERE event_id = ?').bind(op.id)
				]);
			}
			return next;
		}
	}
	throw new HttpError(409, 'The bar is busy. Try again.');
}

async function listOrders(env: Env): Promise<Order[]> {
	const { results } = await env.DB.prepare('SELECT data FROM orders ORDER BY at DESC').all<{
		data: string;
	}>();
	return results.map((row) => JSON.parse(row.data));
}

async function updateOrder(env: Env, id: unknown, change: (order: Order) => Order): Promise<Order> {
	// The guest and the bar can both change an order in the same moment, so each change only
	// lands on the order it was worked out from.
	for (let tries = 0; tries < 5; tries++) {
		const row = await env.DB.prepare('SELECT data FROM orders WHERE id = ?')
			.bind(String(id))
			.first<{ data: string }>();
		if (!row) throw new HttpError(404, 'That order no longer exists.');
		const order = change(JSON.parse(row.data));
		const { meta } = await env.DB.prepare('UPDATE orders SET data = ? WHERE id = ? AND data = ?')
			.bind(JSON.stringify(order), order.id, row.data)
			.run();
		if (meta.changes) return order;
	}
	throw new HttpError(409, 'That order is being changed elsewhere. Try again.');
}

async function body<T>(req: Request): Promise<T> {
	try {
		return (await req.json()) as T;
	} catch {
		throw new HttpError(400, 'Expected a JSON body.');
	}
}

async function api(req: Request, env: Env, path: string, ctx: ExecutionContext): Promise<Response> {
	const route = `${req.method} ${path}`;

	if (route === 'GET /api/menu') {
		const { core } = await readCore(env);
		const menu: PublicMenu = publicMenu(core);
		const code = new URL(req.url).searchParams.get('code');
		const secret = await guestSecret(env);
		if (code) {
			menu.ordering = secret
				? await checkCode(secret, core, code)
				: { ok: false, reason: 'Ordering from your phone is off. Order at the bar.' };
		}
		if (secret && queueIsOpen(core)) menu.queue = true;
		if (menu.queue || menu.ordering?.ok) menu.keys = publicKeys(env);
		return json(env, menu);
	}

	if (route.startsWith('GET /api/logo/')) return logoPicture(env, path.slice('/api/logo/'.length));

	if (route === 'GET /api/health') return json(env, { ok: true, pinSet: Boolean(env.BAR_PIN) });

	if (route === 'POST /api/guest/orders') return json(env, await guestOrder(req, env), 201);

	if (route === 'POST /api/guest/order') {
		await expireUnpaid(env);
		const order = await guestOwned(req, env);
		return json(env, { order: await viewOf(env, order) });
	}

	if (route === 'POST /api/guest/order/cancel') {
		const mine = await guestOwned(req, env);
		if (mine.status !== 'pending' || mine.voided) {
			throw new HttpError(409, 'The bar has already started on it. Ask at the bar if you need to change it.');
		}
		const order = await updateOrder(env, mine.id, (o) => ({ ...o, voided: true }));
		await env.DB.prepare('DELETE FROM push_subs WHERE order_id = ?').bind(order.id).run();
		return json(env, { order: await viewOf(env, order) });
	}

	if (route === 'POST /api/guest/order/push') {
		const { endpoint } = await body<{ endpoint?: string }>(req.clone());
		await subscribe(env, (await guestOwned(req, env)).id, endpoint);
		return json(env, { ok: true });
	}

	if (route === 'POST /api/guest/places') return json(env, await holdPlace(req, env), 201);

	if (route === 'POST /api/guest/place') {
		return json(env, { place: await viewPlace(env, await placeOwned(req, env)) });
	}

	if (route === 'POST /api/guest/place/order') return json(env, { place: await placeOrder(req, env) }, 201);

	if (route === 'POST /api/guest/place/order/cancel') {
		const place = await placeOwned(req, env);
		await dropUnpaid(env, place.id);
		if (await openOrder(env, place.id)) {
			throw new HttpError(409, 'The bar has already started on it. Ask at the bar if you need to change it.');
		}
		return json(env, { place: await viewPlace(env, place) });
	}

	if (route === 'POST /api/guest/place/leave') {
		const { id } = await placeOwned(req, env);
		await dropUnpaid(env, id);
		if (await openOrder(env, id)) throw new HttpError(409, 'The bar is already making your drinks. Ask at the bar.');
		await env.DB.batch([
			env.DB.prepare("UPDATE places SET status = 'left' WHERE id = ? AND status IN ('waiting', 'called')").bind(id),
			env.DB.prepare('DELETE FROM push_subs WHERE order_id = ?').bind(id)
		]);
		return json(env, { place: await viewPlace(env, (await findPlace(env, id))!) });
	}

	if (route === 'POST /api/guest/place/push') {
		const { endpoint } = await body<{ endpoint?: string }>(req.clone());
		await subscribe(env, (await placeOwned(req, env)).id, endpoint);
		return json(env, { ok: true });
	}

	await requireBartender(req, env);

	if (route === 'POST /api/login') return json(env, { ok: true });

	if (route === 'GET /api/state') {
		await expireUnpaid(env);
		const [{ core }, orders] = await Promise.all([readCore(env), listOrders(env)]);
		return json(env, { core, orders, places: await listPlaces(env, core.activeEventId) });
	}

	if (route === 'POST /api/ops') {
		const { op } = await body<{ op: Op }>(req);
		if (!op || typeof op.type !== 'string') throw new HttpError(400, 'Missing action.');
		if (op.type === 'event.logo' && op.logo) throw new HttpError(400, 'Upload the picture instead.');
		return json(env, { core: await writeOp(env, op) });
	}

	if (route === 'POST /api/events/logo') return json(env, { core: await setLogo(req, env) }, 201);

	if (route === 'POST /api/orders') {
		const input = await body<OrderInput>(req);
		const { core } = await readCore(env);
		if (input.place) return json(env, { order: await orderForPlace(env, core, input) }, 201);
		let order: Order;
		try {
			order = buildOrder(core, input, crypto.randomUUID(), new Date().toISOString());
		} catch (err) {
			throw new HttpError(400, err instanceof Error ? err.message : 'That order did not work.');
		}
		await env.DB.prepare('INSERT INTO orders (id, event_id, at, data) VALUES (?, ?, ?, ?)')
			.bind(order.id, order.eventId, order.at, JSON.stringify(order))
			.run();
		return json(env, { order }, 201);
	}

	if (route === 'POST /api/orders/void') {
		const { id, voided, noShow } = await body<{ id: string; voided: boolean; noShow?: boolean }>(req);
		// A no-show is voided too, and keeps that phone from ordering again at this event.
		// Restoring an order clears it.
		const order = await updateOrder(env, id, ({ expired: _, ...o }) => ({
			...o,
			voided: Boolean(voided),
			...(voided && noShow && o.guest ? { expired: true } : {})
		}));
		// A guest whose order is turned down hears about it.
		if (order.voided && order.guest && !order.expired) ctx.waitUntil(alertGuest(env, order, new URL(req.url).origin));
		return json(env, { order });
	}

	if (route === 'POST /api/orders/status') {
		const { id, status, payment } = await body<{ id: string; status: OrderStatus; payment?: string }>(req);
		if (!ORDER_STATUSES.includes(status)) throw new HttpError(400, 'Unknown order status.');
		const order = await updateOrder(env, id, (o) => {
			// The guest changed their mind just before the tap: what was paid for is not what this says.
			if (o.voided && o.guest?.place) {
				throw new HttpError(409, `Number ${o.guest.place.number} is changing their order. Check it again before they pay.`);
			}
			return {
				...o,
				// How a guest paid at the bar, recorded as their order goes to the bartender.
				...(o.guest && o.payment !== 'open' && (payment === 'cash' || payment === 'digital') ? { payment } : {}),
				status,
				queuedAt: status === 'pending' ? undefined : (o.queuedAt ?? (o.status === 'pending' ? new Date().toISOString() : undefined)),
				readyAt: status === 'waiting' || status === 'pending' ? undefined : (o.readyAt ?? new Date().toISOString())
			};
		});
		if (order.guest?.place) {
			const place = await followOrder(env, order.guest.place.id, status);
			if (status === 'ready') ctx.waitUntil(wake(env, order.guest.place.id, new URL(req.url).origin));
			return json(env, { order, place });
		}
		if (order.guest && (status === 'ready' || status === 'served')) {
			ctx.waitUntil(alertGuest(env, order, new URL(req.url).origin));
		}
		return json(env, { order });
	}

	if (route === 'POST /api/places/status') {
		const { id, status } = await body<{ id: string; status: PlaceStatus }>(req);
		if (!PLACE_STATUSES.includes(status) || status === 'left') throw new HttpError(400, 'Unknown queue status.');
		return json(env, { place: await movePlace(env, String(id), status, new URL(req.url).origin, ctx) });
	}

	// For a guest whose phone died: staff show a fresh link for another phone to scan. Only
	// staff can make one, so nobody can take a place by knowing its number.
	if (route === 'POST /api/places/move') {
		const { id } = await body<{ id: string }>(req);
		const key = b64url(crypto.getRandomValues(new Uint8Array(18)));
		const { meta } = await env.DB.prepare("UPDATE places SET place_key = ? WHERE id = ? AND status IN ('waiting', 'called')")
			.bind(await keyHash(key), String(id))
			.run();
		if (!meta.changes) throw new HttpError(409, 'That place is no longer in the queue.');
		return json(env, { key });
	}

	if (route === 'POST /api/places/add') {
		const { name, first } = await body<{ name?: string; first?: boolean }>(req);
		const event = activeEvent((await readCore(env)).core);
		if (!event) throw new HttpError(400, 'No event is being poured right now.');
		const place = await insertPlace(env, event.id, cleanName(name));
		// With nobody in front of them, they are served straight away.
		const ahead = first
			? await env.DB.prepare("SELECT 1 AS n FROM places WHERE event_id = ? AND status = 'waiting' AND number < ? LIMIT 1")
					.bind(event.id, place.number)
					.first()
			: true;
		return json(env, { place: ahead ? place : await movePlace(env, place.id, 'called', new URL(req.url).origin, ctx) }, 201);
	}

	if (route === 'POST /api/guest/codes') {
		const { eventId, tables } = await body<{ eventId: string; tables: string[] }>(req);
		const { core } = await readCore(env);
		const event = core.events.find((e) => e.id === eventId);
		if (!event) throw new HttpError(404, 'That event no longer exists.');
		const secret = await guestSecret(env);
		if (!secret) throw new HttpError(503, 'The bar passphrase is not set on the server.');
		const labels = [...new Set((Array.isArray(tables) ? tables : []).map(cleanTable))].slice(0, 200);
		const codes = await Promise.all(
			(labels.length ? labels : ['']).map(async (table) => ({ table, code: await signCode(secret, event, table) }))
		);
		return json(env, { codes });
	}

	throw new HttpError(404, 'Not found.');
}

// ---------------------------------------------------------------------------------------
// Event logos

/** The kind of picture, going by its first bytes rather than by what was claimed. */
function pictureType(b: Uint8Array): string | null {
	const tag = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
	if (b[0] === 0x89 && tag(1, 4) === 'PNG') return 'image/png';
	if (tag(0, 4) === 'RIFF' && tag(8, 12) === 'WEBP') return 'image/webp';
	return null;
}

async function setLogo(req: Request, env: Env): Promise<CoreState> {
	const { eventId, data, w, h, ink } = await body<Omit<EventLogo, 'id'> & { eventId: string; data: string }>(req);
	if (typeof data !== 'string' || data.length > LOGO_MAX_BYTES * 1.4) {
		throw new HttpError(400, 'That picture is too big. Try a smaller one.');
	}
	let bytes: Uint8Array;
	try {
		bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
	} catch {
		throw new HttpError(400, 'That picture did not arrive whole. Try again.');
	}
	const type = pictureType(bytes);
	if (!type) throw new HttpError(400, 'Use a PNG, JPG, SVG or WebP picture.');
	const id = crypto.randomUUID();
	await env.DB.prepare('INSERT INTO event_logos (id, type, data) VALUES (?, ?, ?)').bind(id, type, bytes.buffer).run();
	try {
		return await writeOp(env, { type: 'event.logo', id: String(eventId), logo: { id, w, h, ink } });
	} catch (err) {
		await env.DB.prepare('DELETE FROM event_logos WHERE id = ?').bind(id).run();
		throw err;
	}
}

async function logoPicture(env: Env, id: string): Promise<Response> {
	const row = await env.DB.prepare('SELECT type, data FROM event_logos WHERE id = ?')
		.bind(id)
		.first<{ type: string; data: number[] }>();
	if (!row) throw new HttpError(404, 'Not found.');
	return new Response(new Uint8Array(row.data), {
		headers: {
			...corsHeaders(env),
			'content-type': row.type,
			'x-content-type-options': 'nosniff',
			// A new picture gets a new id, so this one never changes.
			'cache-control': 'public, max-age=31536000, immutable'
		}
	});
}

// ---------------------------------------------------------------------------------------
// Guests

async function guestSecret(env: Env): Promise<string | null> {
	if (env.GUEST_SECRET) return env.GUEST_SECRET;
	if (!env.BAR_PIN) return null;
	return b64url(await sha256(`pretentious-peacock table codes:${env.BAR_PIN}`));
}

function publicKeys(env: Env): PublicMenu['keys'] {
	const keys: NonNullable<PublicMenu['keys']> = {};
	if (env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET) keys.check = env.TURNSTILE_SITE_KEY;
	if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) keys.push = env.VAPID_PUBLIC_KEY;
	return keys;
}

/** A keyed hash, so the rate limits can count phones and networks without keeping them. */
async function blind(env: Env, kind: string, value: string): Promise<string> {
	return b64url((await sha256(`${(await guestSecret(env)) ?? ''}:${kind}:${value}`)).slice(0, 16));
}

const keyHash = async (key: string) => b64url(await sha256(`order-key:${key}`));

async function recentHits(env: Env, kind: string, who: string, since: number): Promise<number> {
	const row = await env.DB.prepare('SELECT count(*) AS n FROM guest_hits WHERE kind = ? AND who = ? AND at > ?')
		.bind(kind, who, since)
		.first<{ n: number }>();
	return row?.n ?? 0;
}

const tooMany = (wait: string) => new HttpError(429, `That is a lot of ordering. Please wait ${wait} and try again, or order at the bar.`);

/** The bot check, when the bar has one switched on. */
async function passesCheck(env: Env, answer: unknown, ip: string): Promise<boolean> {
	if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return true;
	if (typeof answer !== 'string' || !answer || answer.length > 4096) return false;
	const form = new FormData();
	form.append('secret', env.TURNSTILE_SECRET);
	form.append('response', answer);
	if (ip) form.append('remoteip', ip);
	try {
		const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
		const outcome = (await res.json()) as { success?: boolean };
		return outcome.success === true;
	} catch {
		return false;
	}
}

/** The checks every guest request passes first: the rate limits, a real code and a real phone. */
async function admit(req: Request, env: Env, input: PlaceInput, joining = false) {
	const ip = req.headers.get('cf-connecting-ip') ?? '';
	const now = Date.now();
	const since = now - GUEST_LIMITS.windowMinutes * 60_000;

	// Every attempt counts against the network, so guessing and hammering slow down too.
	const network = await blind(env, 'network', ip || 'unknown');
	if ((await recentHits(env, 'network', network, since)) >= GUEST_LIMITS.perNetwork) throw tooMany('a few minutes');
	await env.DB.batch([
		env.DB.prepare('INSERT INTO guest_hits (kind, who, at) VALUES (?, ?, ?)').bind('network', network, now),
		env.DB.prepare('DELETE FROM guest_hits WHERE at < ?').bind(now - 24 * 3600_000)
	]);

	// Bots fill in every field, including the one people never see.
	if (input.website) throw new HttpError(400, 'That order did not go through.');

	const { core } = await readCore(env);
	const secret = await guestSecret(env);
	if (!secret) throw new HttpError(503, 'Ordering from your phone is off. Order at the bar.');
	// The queue takes guests straight from the public menu, whatever code their phone still has.
	const checked: Ordering = await checkCode(secret, core, input.code ?? '');
	const walkUp = joining && !checked.ok && queueIsOpen(core);
	const ordering: Ordering = walkUp ? { ok: true, table: '', holdMinutes: 0, queue: true } : checked;
	if (!ordering.ok) throw new HttpError(403, ordering.reason);

	const deviceId = String(input.device ?? '');
	if (!/^[A-Za-z0-9_-]{16,64}$/.test(deviceId)) throw new HttpError(400, 'Reload the menu and try again.');
	const device = await blind(env, 'device', deviceId);
	// Counted apart from the printed code, so a flood from afar cannot shut out guests at the bar.
	const code = await blind(env, 'code', walkUp ? 'public menu' : (input.code ?? ''));
	if ((await recentHits(env, 'device', device, since)) >= GUEST_LIMITS.perDevice) throw tooMany('a few minutes');
	const perCode = ordering.table ? GUEST_LIMITS.perCode : GUEST_LIMITS.perBarCode;
	if ((await recentHits(env, 'code', code, since)) >= perCode) throw tooMany('a few minutes');

	/** Count this one against the phone and the code, once it has gone through. */
	const count = env.DB.prepare('INSERT INTO guest_hits (kind, who, at) VALUES (?, ?, ?), (?, ?, ?)').bind(
		'device',
		device,
		now,
		'code',
		code,
		now
	);
	return { core, ordering, event: activeEvent(core)!, device, ip, now, count };
}

async function guestOrder(req: Request, env: Env) {
	const input = await body<GuestOrderInput>(req);
	const { core, ordering, event, device, ip, now, count } = await admit(req, env, input);
	if (ordering.queue) throw new HttpError(403, 'Hold your place in the queue, and order at the bar when it is your turn.');
	await expireUnpaid(env, core);
	const noShow = await env.DB.prepare(
		"SELECT 1 AS n FROM orders WHERE device = ? AND event_id = ? AND json_extract(data, '$.expired') = 1 LIMIT 1"
	)
		.bind(device, event.id)
		.first();
	if (noShow) {
		throw new HttpError(403, 'An earlier order from this phone was never collected, so ordering from it is closed tonight. Order at the bar.');
	}
	const open = await env.DB.prepare(
		`SELECT
			sum(CASE WHEN device = ?1 THEN 1 ELSE 0 END) AS mine,
			sum(CASE WHEN ?2 != '' AND json_extract(data, '$.guest.table') = ?2 THEN 1 ELSE 0 END) AS tables
		FROM orders
		WHERE event_id = ?3 AND guest_key IS NOT NULL
			AND json_extract(data, '$.voided') = 0
			AND json_extract(data, '$.status') IN ('pending', 'waiting', 'ready')`
	)
		.bind(device, ordering.table, event.id)
		.first<{ mine: number | null; tables: number | null }>();
	if ((open?.mine ?? 0) >= GUEST_LIMITS.openPerDevice) {
		throw new HttpError(429, 'You have drinks on the way already. Order more once they arrive.');
	}
	if ((open?.tables ?? 0) >= GUEST_LIMITS.openPerTable) {
		throw new HttpError(429, 'Your table has plenty on the way. Order more once it arrives.');
	}

	if (!(await passesCheck(env, input.check, ip))) {
		throw new HttpError(403, 'We could not tell you are human. Reload the menu and try again.');
	}

	let order: Order;
	try {
		order = buildGuestOrder(core, input, ordering.table, crypto.randomUUID(), new Date(now).toISOString());
	} catch (err) {
		throw new HttpError(400, err instanceof Error ? err.message : 'That order did not work.');
	}
	const key = b64url(crypto.getRandomValues(new Uint8Array(18)));
	await env.DB.batch([
		env.DB.prepare('INSERT INTO orders (id, event_id, at, data, guest_key, device) VALUES (?, ?, ?, ?, ?, ?)').bind(
			order.id,
			order.eventId,
			order.at,
			JSON.stringify(order),
			await keyHash(key),
			device
		),
		count
	]);
	return { order: await viewOf(env, order, core), key };
}

/**
 * Orders collected at the bar wait for the guest to come and pay. Ones nobody came for in
 * time expire as no-shows. Run on every read that shows orders, so no timer is needed.
 */
async function expireUnpaid(env: Env, known?: CoreState) {
	const core = known ?? (await readCore(env)).core;
	const event = activeEvent(core);
	if (!event) return;
	const cutoff = new Date(Date.now() - holdMinutes(event) * 60_000).toISOString();
	await env.DB.prepare(
		`UPDATE orders SET data = json_set(data, '$.voided', json('true'), '$.expired', json('true'))
		WHERE event_id = ? AND at < ? AND guest_key IS NOT NULL
			AND json_extract(data, '$.guest.table') = ''
			AND json_extract(data, '$.status') = 'pending'
			AND json_extract(data, '$.voided') = 0`
	)
		.bind(event.id, cutoff)
		.run();
}

/** The order a guest is asking about, if they hold its key. */
async function guestOwned(req: Request, env: Env): Promise<Order> {
	const { id, key } = await body<{ id?: string; key?: string }>(req);
	if (typeof id !== 'string' || typeof key !== 'string' || key.length > 64) {
		throw new HttpError(404, 'We cannot find that order.');
	}
	const row = await env.DB.prepare('SELECT data, guest_key FROM orders WHERE id = ?')
		.bind(id)
		.first<{ data: string; guest_key: string | null }>();
	if (!row?.guest_key || row.guest_key !== (await keyHash(key))) throw new HttpError(404, 'We cannot find that order.');
	return JSON.parse(row.data);
}

async function viewOf(env: Env, order: Order, known?: CoreState) {
	const core = known ?? (await readCore(env)).core;
	const { results } = await env.DB.prepare('SELECT data FROM orders WHERE event_id = ?')
		.bind(order.eventId)
		.all<{ data: string }>();
	return guestView(order, results.map((r) => JSON.parse(r.data)), core);
}

// ---------------------------------------------------------------------------------------
// Places in the queue

const PLACE_COLUMNS = 'id, event_id, number, at, status, called_at, name, place_key IS NULL AS no_phone';

interface PlaceRow {
	id: string;
	event_id: string;
	number: number;
	at: string;
	status: PlaceStatus;
	called_at: string | null;
	name: string | null;
	no_phone: number;
}

const toPlace = (row: PlaceRow): Place => ({
	id: row.id,
	eventId: row.event_id,
	number: row.number,
	at: row.at,
	status: row.status,
	...(row.called_at ? { calledAt: row.called_at } : {}),
	...(row.name ? { name: row.name } : {}),
	...(row.no_phone ? { noPhone: true } : {})
});

async function listPlaces(env: Env, eventId: string | null): Promise<Place[]> {
	if (!eventId) return [];
	const { results } = await env.DB.prepare(`SELECT ${PLACE_COLUMNS} FROM places WHERE event_id = ? ORDER BY number`)
		.bind(eventId)
		.all<PlaceRow>();
	return results.map(toPlace);
}

async function findPlace(env: Env, id: string): Promise<Place | null> {
	const row = await env.DB.prepare(`SELECT ${PLACE_COLUMNS} FROM places WHERE id = ?`).bind(id).first<PlaceRow>();
	return row ? toPlace(row) : null;
}

/** The number is worked out inside the insert, so two guests at once never share one. */
async function insertPlace(env: Env, eventId: string, name: string, keyed?: { key: string; device: string }): Promise<Place> {
	const row = await env.DB.prepare(
		`INSERT INTO places (id, event_id, number, at, status, name, place_key, device)
		SELECT ?1, ?2, coalesce(max(number), 0) + 1, ?3, 'waiting', ?4, ?5, ?6 FROM places WHERE event_id = ?2
		RETURNING ${PLACE_COLUMNS}`
	)
		.bind(crypto.randomUUID(), eventId, new Date().toISOString(), name || null, keyed?.key ?? null, keyed?.device ?? null)
		.first<PlaceRow>();
	return toPlace(row!);
}

async function holdPlace(req: Request, env: Env) {
	const input = await body<PlaceInput>(req);
	const { core, ordering, event, device, ip, count } = await admit(req, env, input, true);
	if (!ordering.queue) throw new HttpError(403, 'The bar is not keeping a queue right now.');
	const key = b64url(crypto.getRandomValues(new Uint8Array(18)));
	const hash = await keyHash(key);

	// A phone holds one place at a time. Asking again, say after the first answer was lost
	// to a bad connection, hands back the same place with a fresh key.
	const again = () =>
		env.DB.prepare(
			`UPDATE places SET place_key = ? WHERE event_id = ? AND device = ? AND status IN ('waiting', 'called')
			RETURNING ${PLACE_COLUMNS}`
		)
			.bind(hash, event.id, device)
			.first<PlaceRow>();
	const held = await again();
	if (held) return { place: await viewPlace(env, toPlace(held), core), key };

	if (!(await passesCheck(env, input.check, ip))) {
		throw new HttpError(403, 'We could not tell you are human. Reload the menu and try again.');
	}
	let place: Place;
	try {
		place = await insertPlace(env, event.id, cleanName(input.name), { key: hash, device });
	} catch (err) {
		// Two taps at once: the other one got the place.
		const other = await again();
		if (!other) throw err;
		place = toPlace(other);
	}
	await count.run();
	return { place: await viewPlace(env, place, core), key };
}

/** The place a guest is asking about, if they hold its key. */
async function placeOwned(req: Request, env: Env): Promise<Place> {
	const { id, key } = await body<{ id?: string; key?: string }>(req);
	const missing = () => new HttpError(404, 'We cannot find that place in the queue.');
	if (typeof id !== 'string' || typeof key !== 'string' || key.length > 64) throw missing();
	const row = await env.DB.prepare(`SELECT ${PLACE_COLUMNS} FROM places WHERE id = ? AND place_key = ?`)
		.bind(id, await keyHash(key))
		.first<PlaceRow>();
	if (!row) throw missing();
	return toPlace(row);
}

async function viewPlace(env: Env, place: Place, known?: CoreState) {
	const core = known ?? (await readCore(env)).core;
	const row = await env.DB.prepare(
		"SELECT count(*) AS n FROM places WHERE event_id = ? AND status = 'waiting' AND number < ?"
	)
		.bind(place.eventId, place.number)
		.first<{ n: number }>();
	const order = place.status === 'called' ? await openOrder(env, place.id) : undefined;
	return placeView(place, row?.n ?? 0, core, order);
}

/** Staff move a place along. The guest called hears about it, and so does whoever is nearly up. */
async function movePlace(env: Env, id: string, status: PlaceStatus, origin: string, ctx: ExecutionContext): Promise<Place> {
	const before = await findPlace(env, id);
	if (!before) throw new HttpError(404, 'That place no longer exists.');
	let row: PlaceRow | null;
	try {
		row = await env.DB.prepare(
			`UPDATE places SET status = ?1, called_at = CASE WHEN ?1 = 'called' THEN ?2 ELSE called_at END
			WHERE id = ?3 AND status != 'left' RETURNING ${PLACE_COLUMNS}`
		)
			.bind(status, new Date().toISOString(), id)
			.first<PlaceRow>();
	} catch (err) {
		// The one-open-place rule: they have taken a new number since.
		if (/UNIQUE/i.test(String(err))) throw new HttpError(409, `Number ${before.number} has taken a new number since.`);
		throw err;
	}
	if (!row) throw new HttpError(409, `Number ${before.number} has left the queue.`);
	const place = toPlace(row);
	// Nobody came to pay for it.
	if (status === 'skipped') await dropUnpaid(env, id);
	if (before.status === 'waiting' && status === 'called') {
		const near = await env.DB.prepare(
			"SELECT id FROM places WHERE event_id = ? AND status = 'waiting' ORDER BY number LIMIT 1 OFFSET ?"
		)
			.bind(place.eventId, NEARLY)
			.first<{ id: string }>();
		ctx.waitUntil(Promise.all([place.id, near?.id].map((who) => who && wake(env, who, origin))));
	}
	if (status === 'served') await env.DB.prepare('DELETE FROM push_subs WHERE order_id = ?').bind(id).run();
	return place;
}

// ---------------------------------------------------------------------------------------
// Orders from guests who have been called
//
// Their orders are named after the place, "<place id>-<n>", so sending one twice cannot make
// two, and a place's orders are found by its id.

async function placeOrders(env: Env, placeId: string): Promise<Order[]> {
	const { results } = await env.DB.prepare("SELECT data FROM orders WHERE id > ?1 || '-' AND id < ?1 || '.'")
		.bind(placeId)
		.all<{ data: string }>();
	return results.map((r) => JSON.parse(r.data));
}

const openOrder = async (env: Env, placeId: string) => orderFor(await placeOrders(env, placeId), placeId);

/** Void whatever a place ordered and has not paid for. */
async function dropUnpaid(env: Env, placeId: string) {
	await env.DB.prepare(
		`UPDATE orders SET data = json_set(data, '$.voided', json('true'))
		WHERE id > ?1 || '-' AND id < ?1 || '.' AND json_extract(data, '$.status') = 'pending'`
	)
		.bind(placeId)
		.run();
}

/** Save an order for a place, only while its guest is at the bar. False when one got in first. */
async function savePlaceOrder(env: Env, order: Order, place: Place): Promise<boolean> {
	const { meta } = await env.DB.prepare(
		`INSERT OR IGNORE INTO orders (id, event_id, at, data)
		SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM places WHERE id = ?5 AND status = 'called')`
	)
		.bind(order.id, order.eventId, order.at, JSON.stringify(order), place.id)
		.run();
	return meta.changes > 0;
}

const forPlace = (place: Place) => ({
	table: '',
	...(place.name ? { name: place.name } : {}),
	place: { id: place.id, number: place.number }
});

/** A called guest sends their order. Until their turn comes, nobody can. */
async function placeOrder(req: Request, env: Env) {
	const place = await placeOwned(req.clone() as Request, env);
	const { lines } = await body<PlaceOrderInput>(req);
	const { core } = await readCore(env);
	const before = await placeOrders(env, place.id);
	const sent = orderFor(before, place.id);
	// Sent again because the first answer got lost: it is already there.
	if (sent) return viewPlace(env, place, core);
	if (place.status === 'waiting') throw new HttpError(403, 'It is not your turn yet. We will tell you here.');
	if (!placeView(place, 0, core).choose) throw new HttpError(409, 'Your turn has passed. Come and tell the bartender your number.');
	if (before.length >= 20) throw new HttpError(429, 'That is a lot of changes. Order at the bar.');
	let order: Order;
	try {
		order = buildGuestOrder(
			core,
			{ payment: activeEvent(core)?.openBar ? 'open' : 'cash', lines: Array.isArray(lines) ? lines : [] },
			'',
			`${place.id}-${before.length + 1}`,
			new Date().toISOString()
		);
	} catch (err) {
		throw new HttpError(400, err instanceof Error ? err.message : 'That order did not work.');
	}
	if (!(await savePlaceOrder(env, { ...order, guest: forPlace(place) }, place)) && !(await openOrder(env, place.id))) {
		throw new HttpError(409, 'Your turn has passed. Come and tell the bartender your number.');
	}
	return viewPlace(env, place, core);
}

/** Staff take a called guest's order themselves, or correct the one the guest sent. It is paid for. */
async function orderForPlace(env: Env, core: CoreState, input: OrderInput): Promise<Order> {
	const place = await findPlace(env, String(input.place));
	if (!place) throw new HttpError(404, 'That place no longer exists.');
	const before = await placeOrders(env, place.id);
	const sent = orderFor(before, place.id);
	const now = new Date().toISOString();
	let order: Order;
	try {
		order = buildOrder(core, { ...input, eventId: place.eventId }, sent?.id ?? `${place.id}-${before.length + 1}`, sent?.at ?? now);
	} catch (err) {
		throw new HttpError(400, err instanceof Error ? err.message : 'That order did not work.');
	}
	order = { ...order, queuedAt: now, guest: forPlace(place) };
	const already = () => new HttpError(409, `Number ${place.number} already has an order. Check it before they pay.`);
	if (sent) {
		return updateOrder(env, sent.id, (o) => {
			if (o.voided || o.status !== 'pending') throw already();
			return order;
		});
	}
	if (!(await savePlaceOrder(env, order, place))) {
		if (await openOrder(env, place.id)) throw already();
		throw new HttpError(409, `Number ${place.number} is not at the bar. Call them first.`);
	}
	return order;
}

/** A place is served along with its order, and comes back to the bar if the order does. */
async function followOrder(env: Env, placeId: string, status: OrderStatus): Promise<Place | null> {
	const [to, from] = status === 'served' ? ['served', 'called'] : ['called', 'served'];
	try {
		await env.DB.prepare('UPDATE places SET status = ? WHERE id = ? AND status = ?').bind(to, placeId, from).run();
	} catch {
		// They hold a new number by now. The order still moves.
	}
	if (status === 'served') await env.DB.prepare('DELETE FROM push_subs WHERE order_id = ?').bind(placeId).run();
	return findPlace(env, placeId);
}

// ---------------------------------------------------------------------------------------
// Alerts

/** Remember where to send alerts about an order or a place. */
async function subscribe(env: Env, id: string, endpoint: unknown) {
	if (!pushEndpointAllowed(endpoint)) throw new HttpError(400, 'Alerts are not available on this browser.');
	const { n } = (await env.DB.prepare('SELECT count(*) AS n FROM push_subs WHERE order_id = ?')
		.bind(id)
		.first<{ n: number }>()) ?? { n: 0 };
	if (n >= 3) throw new HttpError(429, 'Alerts are already on.');
	await env.DB.prepare('INSERT OR IGNORE INTO push_subs (order_id, endpoint) VALUES (?, ?)').bind(id, endpoint).run();
}

/** Wake the phones following an order or a place. Their service worker then asks what happened and says so. */
async function wake(env: Env, id: string, origin: string) {
	if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return;
	const keys: VapidKeys = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
	const { results } = await env.DB.prepare('SELECT endpoint FROM push_subs WHERE order_id = ?')
		.bind(id)
		.all<{ endpoint: string }>();
	for (const { endpoint } of results) {
		try {
			const alive = await sendPush(keys, endpoint, origin);
			if (!alive) {
				await env.DB.prepare('DELETE FROM push_subs WHERE order_id = ? AND endpoint = ?').bind(id, endpoint).run();
			}
		} catch (err) {
			console.warn('Push failed', err);
		}
	}
}

async function alertGuest(env: Env, order: Order, origin: string) {
	if (order.status !== 'served') await wake(env, order.id, origin);
	// Nothing more to say about a finished order: forget where to say it.
	if (order.voided || order.status === 'served') {
		await env.DB.prepare('DELETE FROM push_subs WHERE order_id = ?').bind(order.id).run();
	}
}

export default {
	async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const { pathname } = new URL(req.url);
		if (pathname.startsWith('/api/')) {
			if (req.method === 'OPTIONS') {
				return new Response(null, { status: 204, headers: corsHeaders(env) });
			}
			try {
				return await api(req, env, pathname, ctx);
			} catch (err) {
				if (err instanceof HttpError) return json(env, { error: err.message }, err.status);
				console.error(err);
				return json(env, { error: 'Something went wrong behind the bar.' }, 500);
			}
		}
		// Everything else is the built site, when it is deployed alongside the API.
		return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
	}
} satisfies ExportedHandler<Env>;

/**
 * What a guest's own phone remembers: the table code they scanned, a random id for this
 * phone, and the orders they placed with the key to each. No account and no contact details.
 */
import { api, BASE } from './api.ts';
import { readCode } from './shared/guest.ts';
import { isHeld } from './shared/places.ts';
import type { GuestOrderView, PlaceView } from './shared/types.ts';

const CODE_KEY = 'pp-table-code';
const DEVICE_KEY = 'pp-device';
const ORDERS_KEY = 'pp-my-orders';
const PLACE_KEY = 'pp-my-place';
const ROUND_KEY = 'pp-round';
/** A scanned code is kept for one night out. */
const CODE_HOURS = 12;
/** So are the orders placed with it. */
const ORDER_HOURS = 12;

export interface MyOrder {
	id: string;
	key: string;
	at: string;
}

function read<T>(key: string, fallback: T): T {
	try {
		const saved = localStorage.getItem(key);
		return saved ? (JSON.parse(saved) as T) : fallback;
	} catch {
		return fallback;
	}
}

function write(key: string, value: unknown) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		// Private windows can refuse. Everything still works until the page closes.
	}
}

const fresh = (iso: string, hours: number) => Date.now() - new Date(iso).getTime() < hours * 3600_000;

/** A place in the queue, with the last this phone heard of it, for when the signal is bad. */
export interface MyPlace extends MyOrder {
	view?: PlaceView;
	/** The event whose code was scanned for it, when known. */
	eventId?: string;
}

class Guest {
	code = $state<string | null>(null);
	orders = $state<MyOrder[]>([]);
	/** The place this phone holds in the queue, or the last one it held. */
	place = $state<MyPlace | null>(null);
	/** Whether this visit has already shown the place, so the menu does not keep sending them back. */
	shownPlace = false;

	constructor() {
		if (typeof localStorage === 'undefined') return;
		const saved = read<{ code: string; at: string } | null>(CODE_KEY, null);
		if (saved && fresh(saved.at, CODE_HOURS)) this.code = saved.code;
		this.orders = read<MyOrder[]>(ORDERS_KEY, []).filter((o) => fresh(o.at, ORDER_HOURS));
		const place = read<MyPlace | null>(PLACE_KEY, null);
		if (place && fresh(place.at, ORDER_HOURS)) this.place = place;
	}

	/** The table on the scanned code, before the server has checked it. */
	get table(): string | null {
		return this.code ? (readCode(this.code)?.table ?? null) : null;
	}

	scanned(code: string) {
		this.code = code;
		write(CODE_KEY, { code, at: new Date().toISOString() });
	}

	/** A random id for this phone, for the per-phone limits. Not tied to anything else. */
	get device(): string {
		let id = read<string | null>(DEVICE_KEY, null);
		if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
			const bytes = crypto.getRandomValues(new Uint8Array(18));
			id = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
			write(DEVICE_KEY, id);
		}
		return id;
	}

	remember(order: GuestOrderView, key: string) {
		this.orders = [{ id: order.id, key, at: order.at }, ...this.orders.filter((o) => o.id !== order.id)];
		write(ORDERS_KEY, this.orders);
		shareWithWorker();
	}

	rememberPlace(place: PlaceView, key: string) {
		const eventId = this.place?.id === place.id ? this.place.eventId : this.code && readCode(this.code)?.eventId;
		const changed = this.place?.id !== place.id || this.place.key !== key;
		this.place = { id: place.id, key, at: place.at, view: place, ...(eventId ? { eventId } : {}) };
		write(PLACE_KEY, this.place);
		if (changed) shareWithWorker();
	}

	forgetPlace(id: string) {
		if (this.place?.id !== id) return;
		this.place = null;
		write(PLACE_KEY, null);
		shareWithWorker();
	}

	/** Where to pick up again after the tab was closed or the phone died: the place still held, if any. */
	get resume(): string | null {
		const p = this.place;
		if (!p || (p.view && (p.view.over || !isHeld(p.view)))) return null;
		// Held at another event than the code just scanned.
		if (p.eventId && this.code && readCode(this.code)?.eventId !== p.eventId) return null;
		return placeLink(p.id, p.key);
	}

	/** Drinks picked but not sent, for the menu to carry on from. Only kept on this phone. */
	keepRound(event: string | undefined, round: Record<string, number>) {
		write(ROUND_KEY, { event, round });
	}

	/** The drinks picked so far at this event. */
	savedRound(event: string | undefined): Record<string, number> {
		const saved = read<{ event?: string; round?: Record<string, number> } | null>(ROUND_KEY, null);
		return (saved?.event === event && saved?.round) || {};
	}

	keyOf(id: string): string | null {
		return this.orders.find((o) => o.id === id)?.key ?? null;
	}
}

export const guest = new Guest();

export const placeLink = (id: string, key: string) => `#/place/${id}/${key}`;
export const orderLink = (id: string, key: string) => `#/order/${id}/${key}`;

// ---------------------------------------------------------------------------------------
// Alerts

export const alertsSupported = () =>
	typeof window !== 'undefined' &&
	'serviceWorker' in navigator &&
	'PushManager' in window &&
	'Notification' in window;

/** iPhones only allow alerts for sites added to the Home Screen. */
export const needsHomeScreen = () =>
	typeof navigator !== 'undefined' &&
	/iPhone|iPad|iPod/.test(navigator.userAgent) &&
	!(window.matchMedia?.('(display-mode: standalone)').matches || 'standalone' in navigator && (navigator as { standalone?: boolean }).standalone);

/** Tell the service worker what to ask about when the bar wakes it. */
async function shareWithWorker() {
	const orders = guest.orders.map(({ id, key }) => ({ id, key }));
	const place = guest.place && { id: guest.place.id, key: guest.place.key };
	if (typeof caches === 'undefined') return;
	try {
		const cache = await caches.open('pp-guest');
		const api = new URL(`${BASE}/api/`, location.href).href;
		const page = `${location.origin}${location.pathname}`;
		await cache.put(
			'/pp-guest/orders',
			new Response(JSON.stringify({ api, page, orders, place }), {
				headers: { 'content-type': 'application/json' }
			})
		);
	} catch {
		// Without it the alert still arrives, with a general message.
	}
}

function keyBytes(key: string): Uint8Array<ArrayBuffer> {
	const bin = atob(key.replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/**
 * Ask for permission and subscribe this phone to alerts for one order or place.
 * Returns what happened, in words the guest can read.
 */
export async function enableAlerts(
	id: string,
	key: string,
	pushKey: string | undefined,
	subscribe: (id: string, key: string, endpoint: string) => Promise<unknown> = api.guestPush
): Promise<'on' | 'blocked' | 'page'> {
	if (!alertsSupported()) return 'page';
	const permission = await Notification.requestPermission();
	if (permission !== 'granted') return 'blocked';
	await shareWithWorker();
	if (!pushKey) return 'page';
	try {
		const registration = await navigator.serviceWorker.ready;
		const subscription =
			(await registration.pushManager.getSubscription()) ??
			(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) }));
		await subscribe(id, key, subscription.endpoint);
		return 'on';
	} catch {
		return 'page';
	}
}

/** Say it on this phone now, for a page that is open but maybe not in front. */
export async function notifyHere(title: string, body: string, tag: string, url: string) {
	navigator.vibrate?.([200, 100, 200]);
	if (!alertsSupported() || Notification.permission !== 'granted') return;
	try {
		const registration = await navigator.serviceWorker.ready;
		await registration.showNotification(title, { body, tag, icon: 'app-icon-192.png', data: { url } });
	} catch {
		// The page itself shows the news.
	}
}

/** A short two-note chime, for a phone lying on the table with the page open. */
export function chime() {
	try {
		const ctx = new AudioContext();
		[0, 0.18].forEach((delay, i) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.frequency.value = i ? 1046.5 : 784;
			gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
			gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + delay + 0.02);
			gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.5);
			osc.connect(gain).connect(ctx.destination);
			osc.start(ctx.currentTime + delay);
			osc.stop(ctx.currentTime + delay + 0.55);
		});
	} catch {
		// No sound, then. The page and the alert still say it.
	}
}

// ---------------------------------------------------------------------------------------
// The bot check

type Turnstile = {
	render: (el: HTMLElement, options: Record<string, unknown>) => string;
	reset: (id?: string) => void;
};
const turnstile = () => (window as unknown as { turnstile?: Turnstile }).turnstile;

/** Show the invisible bot check in `box`. Returns a function that starts it over after a refusal. */
export function botCheck(box: HTMLElement, siteKey: string, answered: (answer: string) => void): () => void {
	let widget: string | undefined;
	const render = () => {
		// The guest may have moved on while the script loaded.
		if (!box.isConnected) return;
		widget = turnstile()?.render(box, {
			sitekey: siteKey,
			appearance: 'interaction-only',
			callback: answered,
			'expired-callback': () => answered('')
		});
	};
	if (turnstile()) render();
	else {
		const script = document.createElement('script');
		script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
		script.async = true;
		script.onload = render;
		document.head.append(script);
	}
	return () => {
		if (widget) turnstile()?.reset(widget);
		answered('');
	};
}

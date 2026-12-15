/**
 * What a guest's own phone remembers: the table code they scanned, a random id for this
 * phone, and the orders they placed with the key to each. No account and no contact details.
 */
import { api, BASE } from './api.ts';
import { readCode } from './shared/guest.ts';
import type { GuestOrderView } from './shared/types.ts';

const CODE_KEY = 'pp-table-code';
const DEVICE_KEY = 'pp-device';
const ORDERS_KEY = 'pp-my-orders';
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

class Guest {
	code = $state<string | null>(null);
	orders = $state<MyOrder[]>([]);

	constructor() {
		if (typeof localStorage === 'undefined') return;
		const saved = read<{ code: string; at: string } | null>(CODE_KEY, null);
		if (saved && fresh(saved.at, CODE_HOURS)) this.code = saved.code;
		this.orders = read<MyOrder[]>(ORDERS_KEY, []).filter((o) => fresh(o.at, ORDER_HOURS));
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
		shareWithWorker(this.orders);
	}

	keyOf(id: string): string | null {
		return this.orders.find((o) => o.id === id)?.key ?? null;
	}
}

export const guest = new Guest();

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

/** Tell the service worker which orders to ask about when the bar wakes it. */
async function shareWithWorker(orders: MyOrder[]) {
	if (typeof caches === 'undefined') return;
	try {
		const cache = await caches.open('pp-guest');
		const api = new URL(`${BASE}/api/`, location.href).href;
		const page = `${location.origin}${location.pathname}`;
		await cache.put(
			'/pp-guest/orders',
			new Response(JSON.stringify({ api, page, orders: orders.map(({ id, key }) => ({ id, key })) }), {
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
 * Ask for permission and subscribe this phone to alerts for one order.
 * Returns what happened, in words the guest can read.
 */
export async function enableAlerts(id: string, key: string, pushKey: string | undefined): Promise<'on' | 'blocked' | 'page'> {
	if (!alertsSupported()) return 'page';
	const permission = await Notification.requestPermission();
	if (permission !== 'granted') return 'blocked';
	await shareWithWorker(guest.orders);
	if (!pushKey) return 'page';
	try {
		const registration = await navigator.serviceWorker.ready;
		const subscription =
			(await registration.pushManager.getSubscription()) ??
			(await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) }));
		await api.guestPush(id, key, subscription.endpoint);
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

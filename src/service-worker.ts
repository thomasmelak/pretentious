/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
/**
 * Only here for guest alerts: it caches nothing. The bar wakes it with an empty push, and it
 * asks the API about the guest's orders and says what changed.
 */
import { alertText } from './lib/shared/guest.ts';
import { placeAlert } from './lib/shared/places.ts';
import type { GuestOrderView, PlaceView } from './lib/shared/types.ts';

const sw = self as unknown as ServiceWorkerGlobalScope;

interface Saved {
	api: string;
	page: string;
	orders: { id: string; key: string }[];
	place?: { id: string; key: string } | null;
}

sw.addEventListener('install', () => sw.skipWaiting());
sw.addEventListener('activate', (event) => event.waitUntil(sw.clients.claim()));

async function saved(): Promise<Saved | null> {
	try {
		const res = await (await caches.open('pp-guest')).match('/pp-guest/orders');
		return res ? ((await res.json()) as Saved) : null;
	} catch {
		return null;
	}
}

async function announce() {
	const state = await saved();
	let shown = 0;
	for (const { id, key } of state?.orders ?? []) {
		try {
			const res = await fetch(`${state!.api}guest/order`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id, key })
			});
			if (!res.ok) continue;
			const { order } = (await res.json()) as { order: GuestOrderView };
			const text = alertText(order);
			if (!text) continue;
			const tag = `order-${id}-${order.declined ? 'declined' : order.status}`;
			// The same tag replaces an alert the page already showed, without a second buzz.
			await sw.registration.showNotification(text.title, {
				body: text.body,
				tag,
				icon: 'app-icon-192.png',
				data: { url: `${state!.page}#/order/${id}/${key}` }
			});
			shown++;
		} catch {
			// Try the next one.
		}
	}
	if (state?.place) {
		const { id, key } = state.place;
		try {
			const res = await fetch(`${state.api}guest/place`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ id, key })
			});
			const text = res.ok ? placeAlert(((await res.json()) as { place: PlaceView }).place) : null;
			if (text) {
				await sw.registration.showNotification(text.title, {
					body: text.body,
					tag: text.tag,
					icon: 'app-icon-192.png',
					data: { url: `${state.page}#/place/${id}/${key}` }
				});
				shown++;
			}
		} catch {
			// The general message below will do.
		}
	}
	// Browsers expect every push to show something.
	if (!shown) {
		await sw.registration.showNotification('News from the bar', {
			body: 'Open the menu to see how it is going.',
			tag: 'order-news',
			icon: 'app-icon-192.png',
			data: { url: state?.page ?? sw.registration.scope }
		});
	}
}

sw.addEventListener('push', (event) => event.waitUntil(announce()));

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url: string = event.notification.data?.url ?? sw.registration.scope;
	event.waitUntil(
		(async () => {
			const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
			const open = windows.find((w) => w.url.split('#')[0] === url.split('#')[0]);
			if (open) {
				await open.focus();
				await open.navigate(url).catch(() => {});
			} else {
				await sw.clients.openWindow(url);
			}
		})()
	);
});

import type {
	CoreState,
	EventLogo,
	GuestOrderInput,
	GuestOrderView,
	Op,
	Order,
	OrderInput,
	OrderStatus,
	Payment,
	Place,
	PlaceInput,
	PlaceOrderInput,
	PlaceStatus,
	PlaceView,
	PublicMenu
} from './shared/types.ts';

/** Where the API lives. Empty means "same origin" (dev proxy or single-server hosting). */
export const BASE = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

async function call<T>(path: string, init: { pin?: string; body?: unknown } = {}): Promise<T> {
	let res: Response;
	try {
		res = await fetch(`${BASE}/api${path}`, {
			method: init.body === undefined ? 'GET' : 'POST',
			headers: {
				...(init.pin ? { authorization: `Bearer ${init.pin}` } : {}),
				...(init.body === undefined ? {} : { 'content-type': 'application/json' })
			},
			body: init.body === undefined ? undefined : JSON.stringify(init.body)
		});
	} catch {
		throw new ApiError(0, 'Cannot reach the bar. Check your connection.');
	}
	const data = await res.json().catch(() => null);
	if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Something went wrong.');
	return data as T;
}

export const api = {
	menu: (code?: string) => call<PublicMenu>(code ? `/menu?code=${encodeURIComponent(code)}` : '/menu'),
	guestOrder: (input: GuestOrderInput) => call<{ order: GuestOrderView; key: string }>('/guest/orders', { body: input }),
	guestView: (id: string, key: string) => call<{ order: GuestOrderView }>('/guest/order', { body: { id, key } }),
	guestCancel: (id: string, key: string) =>
		call<{ order: GuestOrderView }>('/guest/order/cancel', { body: { id, key } }),
	guestPush: (id: string, key: string, endpoint: string) =>
		call<{ ok: true }>('/guest/order/push', { body: { id, key, endpoint } }),
	holdPlace: (input: PlaceInput) => call<{ place: PlaceView; key: string }>('/guest/places', { body: input }),
	placeView: (id: string, key: string) => call<{ place: PlaceView }>('/guest/place', { body: { id, key } }),
	placeLeave: (id: string, key: string) => call<{ place: PlaceView }>('/guest/place/leave', { body: { id, key } }),
	/** A called guest's order. Sending it twice makes one order. */
	placeOrder: (input: PlaceOrderInput) => call<{ place: PlaceView }>('/guest/place/order', { body: input }),
	placeOrderCancel: (id: string, key: string) =>
		call<{ place: PlaceView }>('/guest/place/order/cancel', { body: { id, key } }),
	placePush: (id: string, key: string, endpoint: string) =>
		call<{ ok: true }>('/guest/place/push', { body: { id, key, endpoint } }),
	placeStatus: (pin: string, id: string, status: PlaceStatus) =>
		call<{ place: Place }>('/places/status', { pin, body: { id, status } }),
	/** A fresh private link to a guest's place, to move it to another phone. */
	placeMove: (pin: string, id: string) => call<{ key: string }>('/places/move', { pin, body: { id } }),
	/** With `first`, a guest with nobody in front of them is called straight away. */
	placeAdd: (pin: string, name: string, first = false) =>
		call<{ place: Place }>('/places/add', { pin, body: { name, first } }),
	tableCodes: (pin: string, eventId: string, tables: string[]) =>
		call<{ codes: { table: string; code: string }[] }>('/guest/codes', { pin, body: { eventId, tables } }),
	login: (pin: string) => call<{ ok: true }>('/login', { pin, body: {} }),
	state: (pin: string) => call<{ core: CoreState; orders: Order[]; places?: Place[] }>('/state', { pin }),
	op: (pin: string, op: Op) => call<{ core: CoreState }>('/ops', { pin, body: { op } }),
	/** `data` is the picture as base64. */
	eventLogo: (pin: string, eventId: string, logo: Omit<EventLogo, 'id'> & { data: string }) =>
		call<{ core: CoreState }>('/events/logo', { pin, body: { eventId, ...logo } }),
	order: (pin: string, input: OrderInput) =>
		call<{ order: Order }>('/orders', { pin, body: input }),
	voidOrder: (pin: string, id: string, voided: boolean, noShow = false) =>
		call<{ order: Order }>('/orders/void', { pin, body: { id, voided, noShow } }),
	orderStatus: (pin: string, id: string, status: OrderStatus, payment?: Payment) =>
		call<{ order: Order; place?: Place | null }>('/orders/status', { pin, body: { id, status, payment } })
};

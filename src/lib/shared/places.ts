/**
 * Holding a place in the queue: the guest scans the bar's code, gets a number, and is told
 * when it is their turn. Only then can they order, from the same phone or at the bar. They pay
 * at the bar, and the drinks are made once they have.
 */
import { statusOf } from './logic.ts';
import type { BarEvent, CoreState, Order, Place, PlaceStatus, PlaceView } from './types.ts';

/** With this many or fewer ahead, the guest is told to head back to the bar. */
export const NEARLY = 2;

export const PLACE_STATUSES: PlaceStatus[] = ['waiting', 'called', 'served', 'skipped', 'left'];

export const isHeld = (p: Pick<Place, 'status'>) => p.status === 'waiting' || p.status === 'called';

/** Everyone in one state at an event, in the order of their numbers. */
export const placesIn = (places: Place[], eventId: string, status: PlaceStatus) =>
	places.filter((p) => p.eventId === eventId && p.status === status).sort((a, b) => a.number - b.number);

/** What a called guest has ordered and not had yet. Once served, someone called back can order again. */
export const orderFor = (orders: Order[], placeId: string): Order | undefined =>
	orders.find((o) => o.guest?.place?.id === placeId && !o.voided && statusOf(o) !== 'served');

/** What the guest holding a place may see of it. */
export function placeView(place: Place, ahead: number, core: CoreState, order?: Order): PlaceView {
	const event: BarEvent | undefined = core.events.find((e) => e.id === place.eventId);
	return {
		id: place.id,
		number: place.number,
		at: place.at,
		status: place.status,
		ahead: place.status === 'waiting' ? ahead : 0,
		...(place.name ? { name: place.name } : {}),
		event: event?.name ?? '',
		...(event?.logo ? { logo: event.logo } : {}),
		...(event?.byline ? { byline: event.byline } : {}),
		// A place means nothing once its event is over.
		over: core.activeEventId !== place.eventId,
		...(place.status === 'called' && !order && core.activeEventId === place.eventId && event?.guestOrders && event.queueOnly
			? { choose: true }
			: {}),
		...(order
			? {
					order: {
						status: statusOf(order),
						lines: order.lines,
						total: order.total,
						payment: order.payment,
						currency: core.currency
					}
				}
			: {}),
		...(core.theme ? { theme: core.theme } : {})
	};
}

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

/** Where the guest stands, in one line. */
export function placeText(view: Pick<PlaceView, 'status' | 'ahead' | 'over' | 'choose' | 'order'>): string {
	if (view.over && (view.status === 'waiting' || view.status === 'called')) return 'The bar has closed for this event.';
	switch (view.status) {
		case 'waiting':
			if (view.ahead === 0) return 'You are next. Come and stand by the bar.';
			return view.ahead <= NEARLY
				? `Nearly your turn: ${people(view.ahead)} ahead of you. Start heading to the bar.`
				: `${people(view.ahead)} ahead of you.`;
		case 'called':
			if (view.choose) return 'It is your turn. Choose your drinks here, then come to the bar to pay.';
			if (view.order?.status === 'pending') {
				return view.order.payment === 'open'
					? 'We have your order. Come to the bar and show this number, and we make it.'
					: 'We have your order. Come to the bar, show this number and pay, and we make it.';
			}
			if (view.order?.status === 'waiting') return 'We are making your drinks. Stay close to the bar.';
			if (view.order) return 'Your drinks are ready. Collect them at the bar.';
			return 'It is your turn. Come to the bar, show this number and order.';
		case 'served':
			return 'Served. Do enjoy.';
		case 'skipped':
			return 'We called your number and nobody came. Come and tell the bartender, or take a new number.';
		default:
			return 'You left the queue.';
	}
}

/** The alert a guest gets about their place, or null when there is nothing to tell them. */
export function placeAlert(view: Pick<PlaceView, 'id' | 'number' | 'status' | 'ahead' | 'over' | 'choose' | 'order'>) {
	if (view.over) return null;
	if (view.status === 'called' && view.order) {
		if (view.order.status !== 'ready') return null;
		return { title: `Number ${view.number}, your drinks are ready`, body: 'Collect them at the bar.', tag: `place-${view.id}-ready` };
	}
	if (view.status === 'called') {
		return {
			title: `Number ${view.number}, it is your turn`,
			body: view.choose ? 'Choose your drinks on this phone, then come to the bar to pay.' : 'Come to the bar, show your number and order.',
			tag: `place-${view.id}-called`
		};
	}
	if (view.status === 'waiting' && view.ahead <= NEARLY) {
		return { title: `Number ${view.number}, nearly your turn`, body: placeText(view), tag: `place-${view.id}-nearly` };
	}
	return null;
}

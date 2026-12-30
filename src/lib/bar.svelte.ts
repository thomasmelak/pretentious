import { api, ApiError } from './api.ts';
import {
	activeEvent,
	allIngredients,
	allRecipes,
	emptyCore,
	ingredientNames,
	suggest
} from './shared/logic.ts';
import { applyOp } from './shared/reducer.ts';
import { prepareLogo } from './logo.ts';
import type { CoreState, Op, Order, OrderInput, OrderStatus, Payment, Place, PlaceStatus } from './shared/types.ts';

const PIN_KEY = 'pp-bar-pin';
const POLL_MS = 10_000;

/** The bartender's view of the bar: state from the API, updated optimistically. */
class Bar {
	status = $state<'loading' | 'signed-out' | 'ready'>('loading');
	core = $state<CoreState>(emptyCore());
	orders = $state<Order[]>([]);
	/** The live event's queue of guests holding a place. */
	places = $state<Place[]>([]);
	error = $state('');

	ingredients = $derived(allIngredients(this.core));
	recipes = $derived(allRecipes(this.core));
	names = $derived(ingredientNames(this.core));
	shelves = $derived(new Map(this.ingredients.map((i) => [i.id, i.category])));
	active = $derived(activeEvent(this.core));
	suggestions = $derived(suggest(this.recipes, this.core.stock));

	#pin = '';
	#pending = 0;
	#timer: ReturnType<typeof setInterval> | undefined;
	#started = false;

	/** Restore a saved sign-in. Safe to call more than once. */
	async start() {
		if (this.#started) return;
		this.#started = true;
		const saved = localStorage.getItem(PIN_KEY);
		if (!saved) {
			this.status = 'signed-out';
			return;
		}
		this.#pin = saved;
		try {
			await this.refresh();
			this.#ready();
		} catch (err) {
			if (err instanceof ApiError && err.status === 401) this.signOut();
			else {
				this.status = 'signed-out';
				this.error = message(err);
			}
		}
	}

	async signIn(pin: string) {
		await api.login(pin);
		this.#pin = pin;
		localStorage.setItem(PIN_KEY, pin);
		await this.refresh();
		this.#ready();
	}

	signOut() {
		this.#pin = '';
		localStorage.removeItem(PIN_KEY);
		clearInterval(this.#timer);
		this.status = 'signed-out';
		this.core = emptyCore();
		this.orders = [];
		this.places = [];
	}

	#ready() {
		this.status = 'ready';
		this.error = '';
		clearInterval(this.#timer);
		// Pick up changes made on other devices.
		this.#timer = setInterval(() => {
			if (document.visibilityState === 'visible' && this.#pending === 0) {
				this.refresh().catch(() => {});
			}
		}, POLL_MS);
	}

	async refresh() {
		const { core, orders, places } = await api.state(this.#pin);
		if (this.#pending > 0) return;
		this.core = core;
		this.orders = orders;
		this.places = places ?? [];
	}

	/** Apply a change straight away, then confirm it with the server. */
	async dispatch(op: Op): Promise<boolean> {
		let next: CoreState;
		try {
			next = applyOp($state.snapshot(this.core) as CoreState, op);
		} catch (err) {
			this.error = message(err);
			return false;
		}
		this.core = next;
		this.error = '';
		this.#pending++;
		try {
			const { core } = await api.op(this.#pin, op);
			this.#pending--;
			if (this.#pending === 0) this.core = core;
			return true;
		} catch (err) {
			this.#pending--;
			await this.#recover(err);
			return false;
		}
	}

	async placeOrder(input: OrderInput): Promise<boolean> {
		try {
			const { order } = await api.order(this.#pin, input);
			this.orders = [order, ...this.orders.filter((o) => o.id !== order.id)];
			this.error = '';
			return true;
		} catch (err) {
			await this.#recover(err);
			return false;
		}
	}

	async setVoided(order: Order, voided: boolean, noShow = false) {
		try {
			const res = await api.voidOrder(this.#pin, order.id, voided, noShow);
			this.orders = this.orders.map((o) => (o.id === order.id ? res.order : o));
		} catch (err) {
			await this.#recover(err);
		}
	}

	/** Move an order along (bartender to waiter to guest) straight away, then confirm it. */
	async setStatus(order: Order, status: OrderStatus, payment?: Payment): Promise<boolean> {
		const at = new Date().toISOString();
		this.orders = this.orders.map((o) =>
			o.id === order.id
				? {
						...o,
						status,
						queuedAt: status === 'pending' ? undefined : o.queuedAt ?? (o.status === 'pending' ? at : undefined),
						readyAt: status === 'waiting' ? undefined : (o.readyAt ?? at)
					}
				: o
		);
		this.#pending++;
		try {
			const res = await api.orderStatus(this.#pin, order.id, status, payment);
			this.#pending--;
			this.orders = this.orders.map((o) => (o.id === order.id ? res.order : o));
			const { place } = res;
			if (place) this.places = this.places.map((p) => (p.id === place.id ? place : p));
			return true;
		} catch (err) {
			this.#pending--;
			await this.#recover(err);
			return false;
		}
	}

	/** Let a guest's order through to the bartender, recording how they paid if they paid at the bar. */
	accept(order: Order, payment?: Payment) {
		return this.setStatus(order, 'waiting', payment);
	}

	/** A guest who never came to pay: void it, and close ordering from that phone for the event. */
	async noShow(order: Order) {
		await this.setVoided(order, true, true);
	}

	/** Turn a guest's order down. They are told on their phone. */
	async decline(order: Order) {
		await this.setVoided(order, true);
	}

	/** Move a guest's place along: call them to the bar, serve them, or skip them. */
	async setPlace(place: Place, status: PlaceStatus): Promise<boolean> {
		this.#pending++;
		try {
			const res = await api.placeStatus(this.#pin, place.id, status);
			this.#pending--;
			this.places = this.places.map((p) => (p.id === place.id ? res.place : p));
			this.error = '';
			return true;
		} catch (err) {
			this.#pending--;
			await this.#recover(err);
			return false;
		}
	}

	/** A link that moves a guest's place to the phone that opens it. The old phone's link stops working. */
	async movePlace(place: Place): Promise<string> {
		return (await api.placeMove(this.#pin, place.id)).key;
	}

	/** Give a number to a guest who has no phone with them. */
	async addPlace(name: string, first = false): Promise<Place | null> {
		this.#pending++;
		try {
			const { place } = await api.placeAdd(this.#pin, name, first);
			this.#pending--;
			this.places = [...this.places, place];
			this.error = '';
			return place;
		} catch (err) {
			this.#pending--;
			await this.#recover(err);
			return null;
		}
	}

	/** Give an event a logo from a picture file, in place of any it had. */
	async setLogo(eventId: string, file: File): Promise<boolean> {
		this.#pending++;
		try {
			const { core } = await api.eventLogo(this.#pin, eventId, await prepareLogo(file));
			this.#pending--;
			if (this.#pending === 0) this.core = core;
			this.error = '';
			return true;
		} catch (err) {
			this.#pending--;
			await this.#recover(err);
			return false;
		}
	}

	/** Signed links for an event's table QR codes, one per table. */
	async tableCodes(eventId: string, tables: string[]) {
		return (await api.tableCodes(this.#pin, eventId, tables)).codes;
	}

	/** Check for news more often while a screen needs it, such as the bartender's queue. */
	watch(ms: number) {
		const timer = setInterval(() => {
			if (this.status === 'ready' && document.visibilityState === 'visible' && this.#pending === 0) {
				this.refresh().catch(() => {});
			}
		}, ms);
		return () => clearInterval(timer);
	}

	async #recover(err: unknown) {
		if (err instanceof ApiError && err.status === 401) {
			this.signOut();
			return;
		}
		this.error = message(err);
		// Throw away the optimistic change and show what the server has.
		if (this.#pending === 0) await this.refresh().catch(() => {});
	}
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong.');

export const bar = new Bar();

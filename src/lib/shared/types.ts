import type { TasteShape } from './taste.ts';
export type Category =
	| 'spirit'
	| 'liqueur'
	| 'wine'
	| 'mixer'
	| 'juice'
	| 'syrup'
	| 'bitters'
	| 'fresh';

/** The base spirit families guests choose from, as on the website. */
export type Family = 'gin' | 'whiskey' | 'rum' | 'agave' | 'vodka' | 'brandy';

/** Flavour profiles, matching the website's "Pick a mood". */
export type Profile = 'stirred' | 'sour' | 'bitter' | 'long' | 'rich' | 'fruity' | 'herbal';

export interface Ingredient {
	id: string;
	name: string;
	category: Category;
	/** For spirits: which family a drink built on it belongs to. */
	family?: Family;
	/** Added by the bar. */
	custom?: boolean;
	/** A built-in ingredient the bar has renamed or moved. */
	edited?: boolean;
}

export interface RecipeIngredient {
	id: string;
	/** Measure as entered, e.g. "1½ oz", "45 ml" or "2 dashes". */
	amount: string;
	/** Optional ingredients never take a drink off the menu. */
	optional?: boolean;
}

export interface Recipe {
	id: string;
	name: string;
	/** Short descriptor shown as an eyebrow, e.g. "Stirred · Spirit-forward". */
	style: string;
	glass: string;
	method: string;
	/** Tasting note shown to guests. */
	note: string;
	garnish?: string;
	/** Suggested price, used when the drink is added to an event menu. */
	price: number;
	ingredients: RecipeIngredient[];
	/** Flavour profile shown to guests. Worked out from the style when missing. */
	profile?: Profile;
	/** Colour of the drink, as #rrggbb, for the glass on the guest menu. */
	color?: string;
	/** A house recipe the bar created. */
	custom?: boolean;
	/** A classic the bar has changed. Removing the change restores the original. */
	edited?: boolean;
}

/** A small neat pour of a drink, without its mixer, sold next to the full drink. */
export interface Shot {
	price: number;
	/** Size in the glass, before ice. */
	ml: number;
}

export interface MenuItem {
	recipeId: string;
	price: number;
	/** Set when this drink is also sold as a shot at this event. */
	shot?: Shot;
}

/** An event's own logo, shown to guests under the bar's. The picture is stored apart from the state. */
export interface EventLogo {
	/** Where the picture is: /api/logo/<id>. A new picture gets a new id, so phones can cache it. */
	id: string;
	w: number;
	h: number;
	/** Mostly dark or mostly light on a clear background, so it needs a backing on a like-coloured page. */
	ink?: 'dark' | 'light';
}

export interface BarEvent {
	id: string;
	name: string;
	/** ISO date, yyyy-mm-dd. May be empty. */
	date: string;
	items: MenuItem[];
	/** Drinks are on the house: no prices anywhere, and orders go straight to the bar. */
	openBar?: boolean;
	/** How many drinks the bar expects to pour, for the budget. */
	expect?: number;
	/** Guests can order from their own phones by scanning the event's table codes. */
	guestOrders?: boolean;
	/**
	 * With guestOrders: the code only holds a place in the queue. Guests get a number, are told
	 * when it is their turn, and order at the bar.
	 */
	queueOnly?: boolean;
	/** Guest orders go straight into the queue instead of waiting for staff to accept them. */
	autoAccept?: boolean;
	/** Bumped to retire every table code printed so far. */
	codeVersion?: number;
	/**
	 * How long a guest has to come to the bar and pay for an order they collect, in minutes.
	 * After that it expires as a no-show. Unset means HOLD_MINUTES.
	 */
	holdMinutes?: number;
	logo?: EventLogo;
	/** Who pours, such as "Elixirs by Pretentious Peacock", in looks made for a partner's event. */
	byline?: string;
}

/** Everything except orders. Stored as one document. */
export interface CoreState {
	rev: number;
	currency: string;
	/** The look of every screen, guests' included. Unset means the house look. */
	theme?: ThemeId;
	/** Ids of ingredients currently in stock. */
	stock: string[];
	customIngredients: Ingredient[];
	customRecipes: Recipe[];
	events: BarEvent[];
	activeEventId: string | null;
	/** How much is left of the ingredients the bar keeps count of, by ingredient id. */
	levels?: Record<string, Level>;
	/** What the bar pays for its ingredients, by ingredient id. */
	costs?: Record<string, Cost>;
}

/**
 * What the bar pays for an ingredient: `price` for one bottle, carton, bag or piece of
 * `size`. Liquids are sized in millilitres, garnishes and the like one at a time.
 */
export interface Cost {
	price: number;
	size: number;
	unit: 'ml' | 'each';
}

/**
 * A tracked ingredient: what a full restock holds and what is left. Liquids are counted
 * in millilitres, garnishes and the like one at a time.
 */
export interface Level {
	unit: 'ml' | 'each';
	full: number;
	left: number;
	/** Millilitres in one bottle, when it is counted by the bottle. */
	size?: number;
}

/** 'open' is an order at an open bar: nobody pays for it. */
export type Payment = 'cash' | 'digital' | 'open';

export interface OrderLine {
	recipeId: string;
	name: string;
	price: number;
	qty: number;
}

export interface Order {
	id: string;
	eventId: string;
	/** ISO timestamp. */
	at: string;
	lines: OrderLine[];
	total: number;
	payment: Payment;
	voided: boolean;
	/**
	 * Where the order is: waiting for the bartender, ready for the waiter to pick up, or
	 * served. Orders taken before the bartender queue existed have none and count as served.
	 */
	status?: OrderStatus;
	/** ISO timestamp of when it went to the bartender, for an order that was held first. */
	queuedAt?: string;
	/** ISO timestamp of when the bartender marked it ready. */
	readyAt?: string;
	/** Sent by a guest from their own phone, rather than rung up by staff. */
	guest?: GuestInfo;
	/** A guest who never came to pay for it. Voided too. */
	expired?: boolean;
}

export interface GuestInfo {
	/** The table on the code the guest scanned. Empty means they collect at the bar. */
	table: string;
	/** What to call out, if the guest gave a name. */
	name?: string;
	/** Their place in the queue, for a guest who ordered when they were called. */
	place?: { id: string; number: number };
}

/**
 * Where the order is: sent by a guest and held (until staff accept it, or, for drinks
 * collected at the bar, until the guest comes and pays), waiting for the bartender, ready
 * for pickup, or served.
 */
export type OrderStatus = 'pending' | 'waiting' | 'ready' | 'served';
export const ORDER_STATUSES: OrderStatus[] = ['pending', 'waiting', 'ready', 'served'];

export interface OrderInput {
	eventId: string;
	/** The place in the queue of the called guest it is for, if any. */
	place?: string;
	payment: Payment;
	lines: { recipeId: string; qty: number }[];
}

/** What a guest sends from their own phone. */
export interface GuestOrderInput {
	/** The signed code from the table the guest scanned. */
	code: string;
	payment: Payment;
	lines: { recipeId: string; qty: number }[];
	name?: string;
	/** A random id this phone keeps, for the per-phone limits. */
	device: string;
	/** Answer to the bot check, when the bar has one switched on. */
	check?: string;
	/** A field people never see. Bots fill it in. */
	website?: string;
}

/** What a guest can see of their own order. */
export interface GuestOrderView {
	id: string;
	number: number;
	at: string;
	status: OrderStatus;
	/** Staff turned it down, the guest cancelled it, or it expired. */
	declined: boolean;
	/** Nobody came to pay for it in time. */
	expired?: boolean;
	/** For drinks collected at the bar: pay and collect by then, or the order expires. */
	holdUntil?: string;
	lines: OrderLine[];
	total: number;
	payment: Payment;
	table: string;
	name?: string;
	readyAt?: string;
	event: string;
	currency: string;
	theme?: ThemeId;
}

/** What an event's code lets guests do: nothing, hold a place in the queue, or order. */
export type GuestMode = 'off' | 'queue' | 'order';

/**
 * A place in the queue: waiting, called to the bar, served, skipped (called, but nobody
 * came), or given up by the guest.
 */
export type PlaceStatus = 'waiting' | 'called' | 'served' | 'skipped' | 'left';

export interface Place {
	id: string;
	eventId: string;
	number: number;
	/** ISO timestamp. */
	at: string;
	status: PlaceStatus;
	calledAt?: string;
	name?: string;
	/** Staff gave them the number by hand: there is no phone to order from. */
	noPhone?: boolean;
}

/** What a guest sends to hold a place. */
export type PlaceInput = Partial<Pick<GuestOrderInput, 'code'>> &
	Pick<GuestOrderInput, 'name' | 'device' | 'check' | 'website'>;

/** What a guest can see of their own place. */
export interface PlaceOrder {
	status: OrderStatus;
	lines: OrderLine[];
	total: number;
	payment: Payment;
	currency: string;
}

/** A called guest's order, sent from their phone. Their private link says whose it is. */
export interface PlaceOrderInput {
	id: string;
	key: string;
	lines: { recipeId: string; qty: number }[];
}

export interface PlaceView {
	id: string;
	number: number;
	at: string;
	status: PlaceStatus;
	/** How many are still waiting in front of them. */
	ahead: number;
	name?: string;
	event: string;
	logo?: EventLogo;
	byline?: string;
	/** The event is no longer the live one. */
	over: boolean;
	/** They have been called and can send their order from this phone. */
	choose?: boolean;
	/** What they ordered once called. */
	order?: PlaceOrder;
	theme?: ThemeId;
}

/** The looks a bar can wear. `peacock` is the house look; the others are demos. */
export const THEME_IDS = ['peacock', 'eclipse', 'rosebar', 'rosebar-light'] as const;
export type ThemeId = (typeof THEME_IDS)[number];

/** Whether the code a guest scanned lets them order right now, or with `queue`, hold a place. */
export type Ordering = { ok: true; table: string; holdMinutes: number; queue?: true } | { ok: false; reason: string };

/** What a guest sees: only drinks that can be made right now. */
export interface PublicMenu {
	rev: number;
	currency: string;
	theme?: ThemeId;
	event: { name: string; date: string; openBar?: boolean; logo?: EventLogo; byline?: string } | null;
	/** Present when the guest scanned a table code. */
	ordering?: Ordering;
	/** Guests can hold a place in the queue from this menu, without scanning a code. */
	queue?: true;
	/** Public keys the guest's phone needs: the bot check and push alerts. Absent when off. */
	keys?: { check?: string; push?: string };
	items: {
		id: string;
		name: string;
		/** The tab it is listed under. The guest menu shows a tab for every category it is sent. */
		category: string;
		/** On a shot: its size, and the name of the drink it is a shot of. */
		shot?: { of: string; ml: number };
		style: string;
		glass: string;
		note: string;
		garnish?: string;
		method: string;
		color: string;
		profile: Profile;
		/** Base spirit family, or null for aperitifs and liqueur-led drinks. */
		spirit: Family | null;
		/** Alcohol by volume after ice, in percent, worked out from the recipe. */
		abv: number;
		/** How sweet, sour, bitter, fruity, floral and herbal it is, each 0 to 1. */
		taste: TasteShape;
		/** `each` marks a count of pieces, such as one olive, rather than ounces. */
		ingredients: { name: string; amount: string; optional?: boolean; each?: boolean }[];
		price: number;
	}[];
}

export type Op =
	| { type: 'stock.set'; ids: string[]; inStock: boolean }
	| { type: 'ingredient.add'; id: string; name: string; category: Category; family?: Family }
	| { type: 'ingredient.update'; ingredient: Ingredient }
	| { type: 'ingredient.remove'; id: string }
	| { type: 'recipe.add'; recipe: Recipe }
	| { type: 'recipe.update'; recipe: Recipe }
	| { type: 'recipe.remove'; id: string }
	| { type: 'event.create'; id: string; name: string; date: string }
	| { type: 'event.update'; id: string; name: string; date: string }
	| { type: 'event.delete'; id: string }
	| { type: 'event.activate'; id: string | null }
	| { type: 'event.openBar'; id: string; open: boolean }
	| { type: 'event.expect'; id: string; drinks: number }
	| { type: 'event.guestOrders'; id: string; on: boolean }
	| { type: 'event.guestMode'; id: string; mode: GuestMode }
	| { type: 'event.autoAccept'; id: string; on: boolean }
	/** Retire every table code printed for this event so far. */
	| { type: 'event.retireCodes'; id: string }
	| { type: 'event.holdMinutes'; id: string; minutes: number }
	/** Point an event at an uploaded picture, or take its logo away (null). */
	| { type: 'event.logo'; id: string; logo: EventLogo | null }
	/** The line saying who pours. Empty goes back to the look's own, if it has one. */
	| { type: 'event.byline'; id: string; byline: string }
	| { type: 'menu.add'; eventId: string; items: MenuItem[] }
	| { type: 'menu.remove'; eventId: string; recipeId: string }
	| { type: 'menu.price'; eventId: string; recipeId: string; price: number }
	/** Sell a drink on the menu as a shot too, or stop (null). */
	| { type: 'menu.shot'; eventId: string; recipeId: string; shot: Shot | null }
	| { type: 'currency.set'; currency: string }
	| { type: 'theme.set'; theme: ThemeId }
	| { type: 'level.set'; id: string; unit: Level['unit']; full: number; left: number; size?: number }
	| { type: 'level.clear'; id: string }
	| { type: 'cost.set'; id: string; price: number; size: number; unit: Cost['unit'] }
	| { type: 'cost.clear'; id: string }
	/** Back to full, and in stock. */
	| { type: 'level.restock'; id: string }
	/** Drinks made: use up their ingredients. A negative qty puts them back (undo). */
	| { type: 'pour'; recipeId: string; qty: number };

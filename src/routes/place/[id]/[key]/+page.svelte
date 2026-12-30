<script lang="ts">
	import { fade } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { ask } from '#lib/ask.svelte.ts';
	import { api, ApiError } from '#lib/api.ts';
	import { alertsSupported, chime, enableAlerts, guest, needsHomeScreen, notifyHere, placeLink } from '#lib/guest.svelte.ts';
	import { money } from '#lib/format.ts';
	import EventMark from '#lib/components/EventMark.svelte';
	import { calm } from '#lib/motion.ts';
	import { isHeld, NEARLY, placeAlert, placeText } from '#lib/shared/places.ts';
	import type { PlaceView } from '#lib/shared/types.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	// The link itself is the guest's proof that this place is theirs: no account needed.
	const id = $derived(page.params.id ?? '');
	const key = $derived(page.params.key ?? '');

	let place = $state<PlaceView | null>(null);
	let missing = $state('');
	let offline = $state(false);
	/** Shown until the bar answers, so a bad signal does not hide the guest's number. */
	const saved = guest.place?.id === page.params.id ? guest.place?.view : undefined;
	if (saved) place = saved;
	guest.shownPlace = true;
	let leaving = $state(false);
	let pushKey = $state<string | undefined>();
	let alerts = $state<'off' | 'on' | 'blocked' | 'page'>('off');
	/** The last alert given, so each piece of news is told once. */
	let told: string | null = null;
	let first = true;

	const held = $derived(Boolean(place && isHeld(place) && !place.over));
	const nearly = $derived(held && place!.status === 'waiting' && place!.ahead <= NEARLY);
	const called = $derived(held && place!.status === 'called');
	/** Called too late to come, but the bartender may yet call them back. */
	const passed = $derived(Boolean(place?.status === 'skipped' && !place.over));
	const order = $derived(held ? place!.order : undefined);

	$effect(() => {
		if (place) theme.use(place.theme);
	});

	async function load() {
		try {
			place = (await api.placeView(id, key)).place;
			missing = '';
			offline = false;
			guest.rememberPlace(place, key);
			const news = placeAlert(place);
			if (news && news.tag !== told && !first) {
				notifyHere(news.title, news.body, news.tag, `${location.origin}${location.pathname}${placeLink(id, key)}`);
				chime();
			}
			told = news?.tag ?? null;
			first = false;
		} catch (err) {
			if (err instanceof ApiError && err.status === 404) {
				// Moved to another phone, or from another day. Scanning the code again sorts it out.
				missing = err.message;
				place = null;
				guest.forgetPlace(id);
			}
			else offline = true;
		}
	}

	$effect(() => {
		// The push key comes with the menu, for the code this phone scanned.
		if (guest.code) api.menu(guest.code).then((m) => (pushKey = m.keys?.push), () => {});
	});

	$effect(() => {
		void id;
		void key;
		let timer: ReturnType<typeof setTimeout>;
		let stopped = false;
		// Quick when the turn is close, easy on the battery and the signal until then.
		const next = () => {
			if (stopped) return;
			const hidden = document.visibilityState !== 'visible';
			timer = setTimeout(run, hidden ? 30_000 : nearly || called || offline ? 5000 : 12_000);
		};
		const run = async () => {
			clearTimeout(timer);
			if (!place || held || passed || missing) await load();
			next();
		};
		const onVisible = () => document.visibilityState === 'visible' && load();
		load().then(next);
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			stopped = true;
			clearTimeout(timer);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	async function turnOnAlerts() {
		alerts = await enableAlerts(id, key, pushKey, api.placePush);
	}

	let changing = $state(false);

	/** Take the order back while it is not paid for, and carry on from the same drinks on the menu. */
	async function change() {
		if (changing || !order) return;
		const { lines } = order;
		changing = true;
		try {
			place = (await api.placeOrderCancel(id, key)).place;
			guest.rememberPlace(place, key);
			guest.keepRound(place.event, Object.fromEntries(lines.map((l) => [l.recipeId, l.qty])));
			goto('#/');
		} catch (err) {
			toasts.push(err instanceof Error ? err.message : 'That did not work.', 'out');
			load();
		} finally {
			changing = false;
		}
	}

	async function leave() {
		if (leaving || !place) return;
		const sure = await ask({
			title: 'Leave the queue?',
			text: `You give up number ${place.number}${order ? ' and the order you sent' : ''}. If you change your mind, you start again at the back.`,
			yes: 'Leave the queue',
			no: 'Keep my place',
			number: place.number
		});
		if (!sure) return;
		leaving = true;
		try {
			place = (await api.placeLeave(id, key)).place;
		} catch (err) {
			toasts.push(err instanceof Error ? err.message : 'That did not work.', 'out');
		} finally {
			leaving = false;
		}
	}
</script>

<svelte:head>
	<title>{place ? `${called ? 'Your turn · ' : ''}Number ${place.number} · ` : ''}{theme.current.name}</title>
</svelte:head>

<main class="wrap place">
	{#if place}
		<div>
			<EventMark name={place.event} logo={place.logo} byline={place.byline} />
			<p class="eyebrow">{place.event}{place.name ? ` · for ${place.name}` : ''}</p>
		</div>
		<div class="ticket" class:nearly class:called class:done={!held}>
			<span class="eyebrow">Your number</span>
			<span class="number">{place.number}</span>
		</div>
		{#key placeText(place)}
			<p class="headline" in:fade={{ duration: calm(300) }} aria-live="polite">{placeText(place)}</p>
		{/key}
		{#if offline}
			<p class="muted" role="status">No signal, so this may be out of date. Your place is safe, even if this phone dies.</p>
		{/if}

		{#if order}
			<section class="order" aria-label="Your order">
				<ul>
					{#each order.lines as l (l.recipeId)}
						<li><span>{l.qty} × {l.name}</span>{#if order.payment !== 'open'}<span>{money(l.price * l.qty, order.currency)}</span>{/if}</li>
					{/each}
				</ul>
				{#if order.payment !== 'open'}
					<p class="due"><span class="eyebrow">{order.status === 'pending' ? 'To pay at the bar' : 'Paid'}</span><b>{money(order.total, order.currency)}</b></p>
				{/if}
			</section>
		{/if}

		{#if held && !called}
			<section class="alerts">
				{#if alerts === 'on'}
					<p>Alerts are on. We will buzz this phone, even with the screen off.</p>
				{:else if alerts === 'blocked'}
					<p>Alerts are blocked in this browser's settings. Keep this page open and look back now and then.</p>
				{:else if pushKey && alertsSupported() && alerts === 'off'}
					<button class="btn primary" onclick={turnOnAlerts}>Buzz me when it is my turn</button>
					<p class="muted small">No sign-up, no number, no email.</p>
				{:else if pushKey && needsHomeScreen()}
					<p>
						Keep this page open and look back now and then. For alerts on an iPhone, add the menu to
						your Home Screen (Share, then Add to Home Screen) and open it from there.
					</p>
				{:else}
					<p>Keep this page open and look back now and then: a locked phone cannot tell you.</p>
				{/if}
			</section>
		{/if}

		<p class="row actions">
			{#if place.choose}
				<a class="btn primary choose" href="#/">Choose your drinks</a>
			{:else if order?.status === 'pending'}
				<button class="btn" onclick={change} disabled={changing || offline}>Change my order</button>
			{:else if !order}
				<a class="btn" href="#/">{held ? 'Look at the menu' : place.over || !guest.code ? 'Back to the menu' : 'Take a new number'}</a>
			{/if}
			{#if held && !offline && (!order || order.status === 'pending')}<button class="btn quiet" onclick={leave} disabled={leaving}>Leave the queue</button>{/if}
		</p>
	{:else if missing}
		<h1>No such place</h1>
		<p class="headline">{missing} Scan the code at the bar again, or tell the bartender your number.</p>
		<p><a href="#/">Back to the menu</a></p>
	{:else}
		<p class="muted">{offline ? 'No signal. Still trying to find your place…' : 'Finding your place…'}</p>
	{/if}
</main>

<style>
	.place {
		max-width: 560px;
		padding-block: 40px 60px;
		display: grid;
		gap: 22px;
		text-align: center;
	}
	.ticket {
		display: grid;
		justify-items: center;
		gap: 6px;
		padding: 28px 16px 20px;
		border: 1px solid var(--line);
	}
	.number {
		font-family: var(--f-display);
		font-size: clamp(112px, 38vw, 190px);
		line-height: 1;
		color: var(--gilt);
	}
	.nearly {
		border-color: var(--gilt);
	}
	/* Readable from across the bar, and in the sun. */
	.called {
		background: var(--gilt-fill);
		border-color: var(--gilt-fill);
	}
	.called .number,
	.called .eyebrow {
		color: var(--on-gilt);
	}
	.done .number {
		color: var(--muted);
	}
	.choose {
		width: 100%;
		min-height: 60px;
		font-size: 18px;
	}
	.order {
		text-align: left;
		border-block: 1px solid var(--line);
		padding-block: 12px;
	}
	.order ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.order li,
	.due {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 16px;
		padding-block: 6px;
	}
	.due b {
		font-size: 24px;
		color: var(--gilt);
	}
	.headline {
		font-size: 22px;
		line-height: 1.4;
		text-wrap: balance;
	}
	.alerts {
		display: grid;
		gap: 8px;
		justify-items: center;
	}
	.small {
		font-size: 14px;
	}
	.actions {
		justify-content: center;
	}
</style>

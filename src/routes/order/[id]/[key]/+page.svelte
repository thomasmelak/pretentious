<script lang="ts">
	import { fade } from 'svelte/transition';
	import { page } from '$app/state';
	import { api, ApiError } from '#lib/api.ts';
	import GlassIcon from '#lib/components/GlassIcon.svelte';
	import { alertsSupported, enableAlerts, guest, needsHomeScreen, notifyHere, orderLink } from '#lib/guest.svelte.ts';
	import { clock, money } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { alertText } from '#lib/shared/guest.ts';
	import type { GuestOrderView } from '#lib/shared/types.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	// The link itself is the guest's proof that this order is theirs: no account needed.
	const id = $derived(page.params.id ?? '');
	const key = $derived(page.params.key ?? '');

	let order = $state<GuestOrderView | null>(null);
	let missing = $state('');
	let pushKey = $state<string | undefined>();
	let alerts = $state<'off' | 'on' | 'blocked' | 'page'>(
		alertsSupported() && Notification.permission === 'granted' ? 'page' : 'off'
	);
	let cancelling = $state(false);
	let told = '';

	// Wear the bar's look, whichever it is tonight.
	$effect(() => {
		if (order) theme.use(order.theme);
	});

	// Collected at the bar: made once the guest is there and has paid.
	const pickup = $derived(Boolean(order && !order.table));
	const STEPS = $derived([
		{ id: 'pending', label: pickup ? (order?.payment === 'open' ? 'Come to the bar' : 'Pay at the bar') : 'Sent' },
		{ id: 'waiting', label: 'Being made' },
		{ id: 'ready', label: 'Ready' },
		{ id: 'served', label: 'Served' }
	]);
	let now = $state(Date.now());
	const minutesLeft = $derived(
		order?.holdUntil ? Math.max(0, Math.ceil((new Date(order.holdUntil).getTime() - now) / 60_000)) : null
	);
	const at = $derived(order ? STEPS.findIndex((s) => s.id === order!.status) : 0);
	const drinks = $derived(order ? order.lines.reduce((n, l) => n + l.qty, 0) : 0);

	const headline = $derived.by(() => {
		if (!order) return '';
		if (order.expired) return 'This order expired';
		if (order.declined) return 'The bar could not take this order';
		switch (order.status) {
			case 'pending':
				return pickup
					? order.payment === 'open'
						? 'Come to the bar and show this number. We make it then.'
						: 'Come to the bar, show this number and pay. We make it then.'
					: 'Sent. The bar is having a look.';
			case 'waiting':
				return 'Accepted. Your drinks are being made.';
			case 'ready':
				return order.table ? `Ready, and on its way to ${order.table}` : 'Ready. Show this number at the bar.';
			default:
				return 'Served. Do enjoy.';
		}
	});

	async function load() {
		try {
			const res = await api.guestView(id, key);
			order = res.order;
			missing = '';
			// Keep it on this phone too, for the menu and for alerts.
			if (!guest.keyOf(order.id)) guest.remember(order, key);
			const text = alertText(order);
			const tag = `order-${order.id}-${order.declined ? 'declined' : order.status}`;
			if (text && told && told !== tag) {
				notifyHere(text.title, text.body, tag, `${location.origin}${location.pathname}${orderLink(order.id, key)}`);
				chime();
			}
			told = tag;
		} catch (err) {
			if (err instanceof ApiError && err.status === 404) missing = err.message;
		}
	}

	/** A short two-note chime, for a phone lying on the table with the page open. */
	function chime() {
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

	$effect(() => {
		// The push key comes with the menu, for the code this phone scanned.
		if (guest.code) api.menu(guest.code).then((m) => (pushKey = m.keys?.push), () => {});
	});

	$effect(() => {
		void id;
		void key;
		load();
		// Quick while the order is moving, and straight away when the guest comes back to the page.
		const tick = setInterval(() => (now = Date.now()), 15_000);
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible' && order?.status !== 'served' && !order?.declined) load();
		}, 5000);
		const onVisible = () => document.visibilityState === 'visible' && load();
		document.addEventListener('visibilitychange', onVisible);
		return () => {
			clearInterval(timer);
			clearInterval(tick);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	async function turnOnAlerts() {
		alerts = await enableAlerts(id, key, pushKey);
	}

	async function cancel() {
		if (cancelling) return;
		cancelling = true;
		try {
			order = (await api.guestCancel(id, key)).order;
		} catch (err) {
			missing = '';
			toasts.push(err instanceof Error ? err.message : 'That did not work.', 'out');
		} finally {
			cancelling = false;
		}
	}
</script>

<svelte:head>
	<title>{order ? `Order ${order.number} · ` : ''}{theme.current.name}</title>
</svelte:head>

<main class="wrap order">
	{#if order}
		<p class="eyebrow">{order.event}{order.name ? ` · for ${order.name}` : ''}</p>
		{#if order.table}
			<h1>Order {order.number}</h1>
		{:else}
			<!-- Collected at the bar: the number is what the guest shows and listens for. -->
			<p class="pickup" class:ready={order.status === 'ready'}>
				<span class="eyebrow">Your number</span>
				<span class="number">{order.number}</span>
			</p>
		{/if}
		{#key headline}
			<p class="headline" class:ready={order.status === 'ready'} in:fade={{ duration: calm(300) }} aria-live="polite">
				{headline}
			</p>
		{/key}

		{#if minutesLeft !== null && !order.declined}
			<p class="hold" class:soon={minutesLeft <= 5}>
				{minutesLeft > 0
					? `Held for you for ${minutesLeft} more ${minutesLeft === 1 ? 'minute' : 'minutes'}.`
					: 'Your time is nearly up. Come to the bar now.'}
				<span class="muted">After that it expires, and this phone cannot order again tonight.</span>
			</p>
		{/if}
		{#if order.expired}
			<p class="muted">
				Nobody came to collect it in time, so ordering from this phone is closed for tonight. You can
				still order at the bar.
			</p>
		{/if}

		{#if !order.declined}
			<ol class="steps">
				{#each STEPS as step, i (step.id)}
					<li class:done={i < at} class:now={i === at}>{step.label}</li>
				{/each}
			</ol>
		{/if}

		{#if !order.declined && (order.status === 'pending' || order.status === 'waiting')}
			<section class="alerts">
				{#if alerts === 'on'}
					<p>Alerts are on. We will buzz this phone when it is ready, even with the screen off.</p>
				{:else if alerts === 'page'}
					<p>We will buzz this phone when it is ready. Keep this page open.</p>
				{:else if alerts === 'blocked'}
					<p>Alerts are blocked in this browser's settings. Keep this page open and we will update it here.</p>
				{:else if needsHomeScreen()}
					<p>
						Keep this page open and we will update it here. For alerts on an iPhone, add the menu to
						your Home Screen (Share, then Add to Home Screen) and open it from there.
					</p>
				{:else if alertsSupported()}
					<button class="btn primary" onclick={turnOnAlerts}>Tell me when it is ready</button>
					<p class="muted small">One alert for this order. No sign-up, no number, no email.</p>
				{:else}
					<p>Keep this page open and we will update it here.</p>
				{/if}
			</section>
		{/if}

		<section class="card summary">
			<ul>
				{#each order.lines as line (line.recipeId)}
					<li>
						<GlassIcon size={26} />
						<span>{line.qty} × {line.name}</span>
						{#if order.payment !== 'open'}<span class="price">{money(line.price * line.qty, order.currency)}</span>{/if}
					</li>
				{/each}
			</ul>
			<p class="spread">
				<span class="muted">
					{drinks} {drinks === 1 ? 'drink' : 'drinks'} · sent {clock(order.at)}{order.table ? ` · ${order.table}` : ''}
				</span>
				{#if order.payment === 'open'}
					<b>On the house</b>
				{:else}
					<b>
						{money(order.total, order.currency)} ·
						{pickup && order.status === 'pending' ? 'pay at the bar' : order.payment === 'cash' ? 'cash' : 'card or phone'}
					</b>
				{/if}
			</p>
		</section>

		{#if order.status === 'pending' && !order.declined}
			<button class="btn quiet" onclick={cancel} disabled={cancelling}>Cancel this order</button>
		{/if}
		<p class="back"><a href="#/">Back to the menu</a></p>
	{:else if missing}
		<h1>No such order</h1>
		<p class="headline">{missing} It may be from another night.</p>
		<p class="back"><a href="#/">Back to the menu</a></p>
	{:else}
		<p class="muted">Finding your order…</p>
	{/if}
</main>

<style>
	.order {
		max-width: 560px;
		padding-block: 40px 60px;
		display: grid;
		gap: 18px;
		text-align: center;
	}
	.pickup {
		display: grid;
		justify-items: center;
		gap: 2px;
	}
	.pickup .number {
		font-family: var(--f-display);
		font-size: clamp(96px, 32vw, 160px);
		line-height: 1;
		color: var(--gilt);
	}
	.pickup.ready .number {
		animation: glow 1.6s ease-in-out infinite alternate;
	}
	@keyframes glow {
		to {
			text-shadow: 0 0 28px color-mix(in srgb, var(--gilt) 70%, transparent);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pickup.ready .number {
			animation: none;
		}
	}
	.headline {
		font-family: var(--f-serif);
		font-style: italic;
		font-size: 24px;
		color: var(--vellum);
	}
	.headline.ready {
		color: var(--gilt);
		font-size: 28px;
	}
	.hold {
		display: grid;
		gap: 4px;
		padding: 12px 16px;
		border: 1px solid var(--gilt-deep);
		color: var(--gilt);
	}
	.hold.soon {
		border-color: var(--out);
		color: var(--out);
	}
	.hold .muted {
		font-size: 14px;
	}
	.steps {
		list-style: none;
		margin: 4px 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 6px;
	}
	.steps li {
		padding: 10px 2px 7px;
		border-top: 3px solid var(--line);
		font-size: 13px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--muted);
	}
	.steps li.done {
		border-color: var(--gilt-deep);
	}
	.steps li.now {
		border-color: var(--gilt);
		color: var(--gilt);
		font-weight: 600;
	}
	.alerts {
		display: grid;
		gap: 8px;
		justify-items: center;
	}
	.small {
		font-size: 14px;
	}
	.summary {
		text-align: left;
		display: grid;
		gap: 10px;
	}
	.summary ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.summary li {
		display: grid;
		grid-template-columns: auto 1fr auto;
		gap: 10px;
		align-items: center;
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
	}
	.summary b {
		font-weight: 400;
		color: var(--gilt);
	}
	.price {
		color: var(--gilt);
	}
	.back {
		margin-top: 8px;
	}
</style>

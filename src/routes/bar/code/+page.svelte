<script lang="ts">
	import qrcode from 'qrcode-generator';
	import { onMount, untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { bar } from '#lib/bar.svelte.ts';
	import { theme } from '#lib/theme.svelte.ts';

	/**
	 * The bar's code, filling a phone or tablet for guests to scan. It is the same code as the
	 * printed one from the event's page: the server signs it from the event alone.
	 */
	const event = $derived(bar.active);
	const queue = $derived(Boolean(event?.queueOnly));
	/** Changes when the code does: another event, or the old codes retired. */
	const version = $derived(event?.guestOrders ? `${event.id}.${event.codeVersion ?? 0}` : '');

	const SAVED = 'pp-bar-code';
	let svg = $state('');
	let failed = $state('');
	let awake = $state(true);
	let back = $state('#/bar/bartender');

	afterNavigate(({ from }) => {
		if (from?.route.id?.startsWith('/bar/') && from.url.hash) back = from.url.hash;
	});

	function draw(code: string) {
		const qr = qrcode(0, 'M');
		qr.addData(`${location.origin}${location.pathname}#/table/${code}`);
		qr.make();
		svg = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
	}

	async function load() {
		if (!event || !version) return;
		const wanted = version;
		failed = '';
		svg = '';
		// Straight from this device when it has shown the code before, so a weak signal does not matter.
		try {
			const saved = JSON.parse(localStorage.getItem(SAVED) ?? 'null');
			if (saved?.version === wanted) draw(saved.code);
		} catch {
			// Nothing saved, or storage is unavailable.
		}
		try {
			const [{ code }] = await bar.tableCodes(event.id, []);
			if (version !== wanted) return;
			draw(code);
			localStorage.setItem(SAVED, JSON.stringify({ version: wanted, code }));
		} catch (err) {
			if (!svg) failed = err instanceof Error ? err.message : 'Could not get the code.';
		}
	}

	$effect(() => {
		void version;
		untrack(load);
	});

	// Keep the screen on while guests are scanning it. Browsers let go whenever the page is hidden.
	onMount(() => {
		let lock: WakeLockSentinel | undefined;
		let gone = false;
		const hold = async () => {
			if (document.visibilityState !== 'visible') return;
			try {
				lock = await navigator.wakeLock.request('screen');
				awake = true;
				if (gone) lock.release();
			} catch {
				awake = false;
			}
		};
		hold();
		document.addEventListener('visibilitychange', hold);
		return () => {
			gone = true;
			document.removeEventListener('visibilitychange', hold);
			lock?.release();
		};
	});
</script>

<svelte:head>
	<title>{queue ? 'Hold your place' : 'Order from your phone'} · {theme.current.name}</title>
</svelte:head>

<div class="screen">
	{#if version}
		<div class="words">
			<p class="event">{event?.name}</p>
			<h1>{queue ? 'Hold your place' : 'Order from your phone'}</h1>
			<p>{queue ? 'Scan for a number. We call you when it is your turn.' : 'Scan, order, collect at the bar.'}</p>
		</div>
		<div class="qr" role="img" aria-label="The code for guests to scan">
			{#if svg}{@html svg}{:else}<p>{failed || 'Getting the code…'}</p>{/if}
		</div>
		{#if failed}<button class="plain" onclick={load}>Try again</button>{/if}
	{:else}
		<div class="words">
			<h1>No code to show</h1>
			<p>
				{#if event}
					Guests can only look at the menu right now. Change it under "What guests can do with the
					code" on <a href={`#/bar/events/${event.id}`}>{event.name}</a>.
				{:else}
					No event is live. <a href="#/bar/events">Choose one</a> first.
				{/if}
			</p>
		</div>
	{/if}
	<footer>
		{#if version && !awake}<p>This screen may lock by itself. Turn off auto-lock in its settings.</p>{/if}
		<a class="plain" href={back}>Close</a>
	</footer>
</div>

<style>
	/* White in every look, over everything else: a phone camera has to read it in the sun. */
	.screen {
		position: fixed;
		inset: 0;
		z-index: 1000;
		overflow: auto;
		padding: max(20px, env(safe-area-inset-top)) 20px max(12px, env(safe-area-inset-bottom));
		display: grid;
		grid-template-rows: auto 1fr auto;
		justify-items: center;
		gap: 16px;
		text-align: center;
		background: #fff;
		color: #111;
	}
	.words {
		display: grid;
		gap: 6px;
		align-content: center;
		max-width: 22em;
		font-size: clamp(18px, 2.6vmin, 28px);
	}
	h1 {
		font-size: clamp(38px, 8vmin, 84px);
		line-height: 1.1;
		color: #111;
	}
	.event {
		font-weight: 600;
	}
	.qr {
		display: grid;
		place-items: center;
		align-self: center;
		width: min(100%, 64dvh);
		aspect-ratio: 1;
	}
	.qr :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}
	footer {
		display: grid;
		gap: 4px;
		justify-items: center;
		font-size: 15px;
	}
	a {
		color: inherit;
	}
	.plain {
		font: inherit;
		min-height: 44px;
		padding: 10px 24px;
		border: 0;
		background: none;
		color: #555;
		text-decoration: underline;
		cursor: pointer;
	}
	/* A tablet or phone on its side: words beside the code. */
	@media (orientation: landscape) {
		.screen {
			grid-template: 1fr auto / 1fr 1fr;
			align-items: center;
		}
		.qr {
			width: min(100%, 84dvh);
			grid-area: 1 / 2 / 3 / 3;
		}
	}
</style>

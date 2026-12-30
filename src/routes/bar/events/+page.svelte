<script lang="ts">
	import qrcode from 'qrcode-generator';
	import { flip } from 'svelte/animate';
	import { scale } from 'svelte/transition';
	import { ask } from '#lib/ask.svelte.ts';
	import { bar } from '#lib/bar.svelte.ts';
	import Count from '#lib/components/Count.svelte';
	import { eventDate, money, newId } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { menuRows, totals } from '#lib/shared/logic.ts';
	import type { BarEvent, ThemeId } from '#lib/shared/types.ts';
	import { THEMES } from '#lib/theme.svelte.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	let name = $state('');
	let date = $state('');
	let currency = $state(bar.core.currency);

	const guestUrl = `${location.origin}${location.pathname}#/`;
	const qr = $derived.by(() => {
		const code = qrcode(0, 'M');
		code.addData(guestUrl);
		code.make();
		return code.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
	});

	const cards = $derived(
		bar.core.events.map((event) => {
			const rows = menuRows(bar.core, event);
			return {
				event,
				drinks: rows.length,
				available: rows.filter((r) => r.available).length,
				takings: totals(bar.orders.filter((o) => o.eventId === event.id))
			};
		})
	);

	const look = $derived<ThemeId>(bar.core.theme ?? 'peacock');
	const LOOKS: { id: ThemeId; ground: string; ink: string }[] = [
		{ id: 'peacock', ground: '#2C331C', ink: '#E2B988' },
		{ id: 'eclipse', ground: '#070503', ink: '#FFB962' },
		{ id: 'rosebar', ground: '#111010', ink: '#FFFFFF' },
		{ id: 'rosebar-light', ground: '#FAF7F5', ink: '#141212' }
	];

	async function setLook(id: ThemeId) {
		const ok = await bar.dispatch({ type: 'theme.set', theme: id });
		if (ok) toasts.push(id === 'peacock' ? 'Back to The Pretentious Peacock.' : `${THEMES[id].label} is on, for guests too.`, 'ok');
	}

	async function remove(event: BarEvent) {
		const sure = await ask({
			title: `Delete ${event.name}?`,
			text: `Its menu, orders and takings go with it${event.id === bar.active?.id ? ', and it is live right now' : ''}. This cannot be undone.`,
			yes: 'Delete it for good',
			no: 'Keep it',
			icon: 'trash'
		});
		if (sure) bar.dispatch({ type: 'event.delete', id: event.id });
	}

	async function create(e: SubmitEvent) {
		e.preventDefault();
		const first = bar.core.events.length === 0;
		const ok = await bar.dispatch({ type: 'event.create', id: newId(), name, date });
		if (ok) {
			toasts.push(
				first ? `${name.trim()} created, and live. Now give it a menu.` : `${name.trim()} created.`,
				'ok'
			);
			name = date = '';
		}
	}

	function goLive(event: BarEvent) {
		bar.dispatch({ type: 'event.activate', id: event.id });
		toasts.push(`${event.name} is live. Guests now see its menu.`, 'ok');
	}

	function end(event: BarEvent) {
		bar.dispatch({ type: 'event.activate', id: null });
		toasts.push(`${event.name} has ended. The guest menu is resting.`);
	}
</script>

<div class="page-head">
	<div>
		<h1>Events</h1>
		<p class="muted">
			Every event has its own menu and prices. Guests see the menu of the event that is live.
		</p>
	</div>
</div>

<form class="card new" onsubmit={create}>
	<label>Event name <input bind:value={name} required maxlength="80" placeholder="Gallery opening" /></label>
	<label>Date <input type="date" bind:value={date} /></label>
	<button class="btn primary">Create event</button>
</form>

<section>
	{#if cards.length}
		<div class="grid">
			{#each cards as c (c.event.id)}
				{@const live = bar.core.activeEventId === c.event.id}
				<article
					class="card"
					class:live
					animate:flip={{ duration: calm(350) }}
					in:scale={{ start: 0.92, duration: calm(350) }}
					out:scale={{ start: 0.92, duration: calm(200) }}
				>
					<div class="spread">
						<p class="eyebrow">{c.event.date ? eventDate(c.event.date) : 'No date set'}</p>
						{#if live}<span class="badge pick">Live</span>{/if}
						{#if c.event.openBar}<span class="badge ok">Open bar</span>{/if}
					</div>
					<h2>{c.event.name}</h2>
					<p class="muted">
						{c.drinks} on the menu · {c.available} available now
					</p>
					<dl>
						<div><dt>Cash</dt><dd><Count value={c.takings.cash} currency={bar.core.currency} /></dd></div>
						<div>
							<dt>Digital</dt>
							<dd><Count value={c.takings.digital} currency={bar.core.currency} /></dd>
						</div>
						<div><dt>Total</dt><dd><Count value={c.takings.total} currency={bar.core.currency} /></dd></div>
					</dl>
					<div class="row actions">
						<a class="btn small primary" href={`#/bar/events/${c.event.id}`}>Edit menu</a>
						{#if !live}
							<button class="btn small" onclick={() => goLive(c.event)}>Go live</button>
						{:else}
							<button class="btn small quiet" onclick={() => end(c.event)}>End</button>
						{/if}
						<button
							class="btn small quiet"
							onclick={() => remove(c.event)}
						>
							Delete
						</button>
					</div>
				</article>
			{/each}
		</div>
	{:else}
		<p class="empty">No events yet. Create the first one above.</p>
	{/if}
</section>

<section class="settings">
	<div class="card">
		<h2>Guest menu</h2>
		<p class="muted">Print this or prop it on the bar. It always shows the live event.</p>
		<div class="qr" aria-label="QR code for the guest menu">{@html qr}</div>
		<a href={guestUrl}>{guestUrl}</a>
	</div>
	<form
		class="card"
		onsubmit={(e) => {
			e.preventDefault();
			bar.dispatch({ type: 'currency.set', currency });
		}}
	>
		<h2>Currency</h2>
		<label>
			Three-letter code
			<input bind:value={currency} maxlength="3" required placeholder="ETB" />
		</label>
		<p class="muted">Prices look like {money(12.5, bar.core.currency)}.</p>
		<div><button class="btn">Save</button></div>
	</form>
	<div class="card look">
		<h2>Look</h2>
		<p class="muted">
			Dress the guest menu and these screens for an event or in a client's brand. Guests' phones
			follow within about 15 seconds. Pick the Peacock to go back.
		</p>
		<div class="looks" role="radiogroup" aria-label="Look">
			{#each LOOKS as l (l.id)}
				<label class="look-pick" class:on={look === l.id}>
					<input type="radio" name="look" checked={look === l.id} onchange={() => setLook(l.id)} />
					<span class="swatch" style:background={l.ground} style:color={l.ink} aria-hidden="true">
						{#if THEMES[l.id].event}
							<img class="partner" src={THEMES[l.id].event?.logo.src} alt="" />
						{:else}
							<img src={THEMES[l.id].mark} alt="" width="30" height="30" />
							<span>Aa</span>
						{/if}
					</span>
					<span>{THEMES[l.id].label}</span>
				</label>
			{/each}
		</div>
	</div>
</section>

<style>
	.partner {
		width: 62px;
		height: auto;
	}
	.new {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		align-items: end;
		gap: 12px;
	}
	.live {
		border-color: var(--peacock);
		box-shadow: 0 0 0 1px var(--peacock);
	}
	article.card:hover {
		transform: translateY(-3px);
	}
	dl {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		margin: 4px 0;
		border-top: 1px solid var(--line);
		border-bottom: 1px solid var(--line);
	}
	dl div {
		padding: 10px 0;
	}
	dt {
		font-size: 12px;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--muted);
	}
	dd {
		margin: 0;
		color: var(--gilt);
		font-variant-numeric: tabular-nums;
		font-size: 19px;
	}
	.actions {
		margin-top: auto;
	}
	.settings {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		gap: 16px;
	}
	.qr {
		width: 180px;
		background: var(--paper);
		padding: 6px;
	}
	.qr :global(svg) {
		display: block;
		width: 100%;
		height: auto;
	}
	.settings a {
		overflow-wrap: anywhere;
	}
	.looks {
		display: grid;
		gap: 8px;
		margin-top: 6px;
	}
	.look-pick {
		display: flex;
		flex-direction: row;
		align-items: center;
		gap: 12px;
		padding: 8px 12px 8px 8px;
		border: 1px solid var(--line);
		cursor: pointer;
		text-transform: none;
		letter-spacing: normal;
		font-size: 16px;
		font-weight: 600;
		color: var(--vellum);
		transition: border-color 200ms, box-shadow 200ms;
	}
	.look-pick.on {
		border-color: var(--gilt);
		box-shadow: 0 0 0 1px var(--gilt);
	}
	.look-pick input {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
		min-height: 0;
	}
	.look-pick:has(input:focus-visible) {
		outline: 2px solid var(--peacock);
		outline-offset: 2px;
	}
	.swatch {
		flex: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 10px 6px 6px;
		border: 1px solid rgb(128 128 128 / 0.3);
		font-family: Georgia, serif;
		font-size: 18px;
	}
</style>

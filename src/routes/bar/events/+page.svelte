<script lang="ts">
	import qrcode from 'qrcode-generator';
	import { flip } from 'svelte/animate';
	import { scale } from 'svelte/transition';
	import { bar } from '#lib/bar.svelte.ts';
	import Count from '#lib/components/Count.svelte';
	import { eventDate, money, newId } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { menuRows, totals } from '#lib/shared/logic.ts';
	import type { BarEvent } from '#lib/shared/types.ts';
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

	const rosebar = $derived(bar.core.theme === 'rosebar');

	async function setLook(on: boolean) {
		const ok = await bar.dispatch({ type: 'theme.set', theme: on ? 'rosebar' : 'peacock' });
		if (ok) toasts.push(on ? `${THEMES.rosebar.label} look is on, for guests too.` : 'Back to The Pretentious Peacock.', 'ok');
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
							onclick={() =>
								confirm(`Delete ${c.event.name} and its orders? This cannot be undone.`) &&
								bar.dispatch({ type: 'event.delete', id: c.event.id })}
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
			Dress the guest menu and these screens in a client's brand for a demo. Guests' phones
			follow within about 15 seconds. Switch it off to go back to the Peacock.
		</p>
		<label class="switch">
			<input
				type="checkbox"
				role="switch"
				checked={rosebar}
				onchange={(e) => setLook(e.currentTarget.checked)}
			/>
			<span class="track" aria-hidden="true"><span class="knob"></span></span>
			<span class="which">
				<img src={THEMES.rosebar.mark} alt="" width="28" height="28" />
				{THEMES.rosebar.label}
			</span>
		</label>
	</div>
</section>

<style>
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
		background: var(--vellum);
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
	.switch {
		display: flex;
		align-items: center;
		gap: 14px;
		margin-top: 6px;
		cursor: pointer;
		text-transform: none;
		letter-spacing: normal;
		font-size: 17px;
		font-weight: 600;
		color: var(--vellum);
	}
	.switch input {
		position: absolute;
		opacity: 0;
		width: 1px;
		height: 1px;
		min-height: 0;
	}
	.track {
		flex: none;
		position: relative;
		width: 52px;
		height: 30px;
		border-radius: 15px;
		border: 1px solid var(--line);
		background: var(--olive-deep);
		transition: background 200ms, border-color 200ms;
	}
	.knob {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: var(--muted);
		transition: transform 220ms cubic-bezier(0.3, 0.7, 0.2, 1), background 200ms;
	}
	.switch input:checked + .track {
		background: var(--gilt-fill);
		border-color: var(--gilt-fill);
	}
	.switch input:checked + .track .knob {
		transform: translateX(22px);
		background: var(--on-gilt);
	}
	.switch input:focus-visible + .track {
		outline: 2px solid var(--peacock);
		outline-offset: 2px;
	}
	.which {
		display: inline-flex;
		align-items: center;
		gap: 10px;
	}
	@media (prefers-reduced-motion: reduce) {
		.track,
		.knob {
			transition: none;
		}
	}
</style>

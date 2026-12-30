<script lang="ts">
	import qrcode from 'qrcode-generator';
	import { flip } from 'svelte/animate';
	import { slide } from 'svelte/transition';
	import { bar } from '#lib/bar.svelte.ts';
	import { placeLink } from '#lib/guest.svelte.ts';
	import PlaceOrder from '#lib/components/PlaceOrder.svelte';
	import { money } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { NAME_MAX } from '#lib/shared/guest.ts';
	import { roundsText } from '#lib/shared/logic.ts';
	import { orderFor, placesIn } from '#lib/shared/places.ts';
	import type { Order, Payment, Place, PlaceStatus } from '#lib/shared/types.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	/**
	 * Guests holding a place in the queue. Call the next one, and they order from their phone
	 * (or the bartender takes it here). One tap says they paid and sends it to be made. Handing
	 * the drinks over, on the Bartender screen, finishes their place too.
	 */
	const event = $derived(bar.active);
	const waiting = $derived(event ? placesIn(bar.places, event.id, 'waiting') : []);
	const called = $derived(
		event ? placesIn(bar.places, event.id, 'called').map((place) => ({ place, order: orderFor(bar.orders, place.id) })) : []
	);
	// Paid ones have moved on to the bartender's list, so they do not need a card here.
	const making = $derived(called.filter((c) => c.order?.status === 'waiting'));
	const atBar = $derived(called.filter((c) => c.order?.status !== 'waiting'));
	/** Called this long ago with nothing ordered: probably not coming. */
	const LATE_MINUTES = 5;
	let find = $state('');
	const wanted = $derived(find.trim().toLowerCase());
	/** A guest looked up by number or name; otherwise the last few dealt with, in case of a slip. */
	const found = $derived(
		wanted
			? bar.places
					.filter(
						(p) =>
							p.eventId === event?.id &&
							p.status !== 'left' &&
							(String(p.number) === wanted || p.name?.toLowerCase().includes(wanted))
					)
					.slice(0, 8)
			: bar.places
					.filter((p) => p.eventId === event?.id && (p.status === 'skipped' || p.status === 'served'))
					.sort((a, b) => (b.calledAt ?? '').localeCompare(a.calledAt ?? ''))
					.slice(0, 8)
	);
	const show = $derived(Boolean(event?.queueOnly || waiting.length || called.length));

	let busy = $state(false);
	let name = $state('');
	let now = $state(Date.now());

	$effect(() => {
		const tick = setInterval(() => (now = Date.now()), 15_000);
		return () => clearInterval(tick);
	});

	const minutes = (iso: string) => {
		const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
		return m < 1 ? 'just now' : `${m} min`;
	};
	const late = (p: Place) => now - new Date(p.calledAt ?? p.at).getTime() > LATE_MINUTES * 60_000;
	const since = (p: Place) => {
		const m = minutes(p.calledAt ?? p.at);
		return m === 'just now' ? 'called just now' : `called ${m} ago`;
	};
	const label = (p: Place) => (p.name ? `${p.number} · ${p.name}` : `${p.number}`);

	async function move(p: Place, status: PlaceStatus) {
		if (busy) return;
		busy = true;
		await bar.setPlace(p, status);
		busy = false;
	}

	// An order can land while the bartender is further down the page, on a recipe.
	let seen: Set<string> | null = null;
	let panel = $state<HTMLElement>();
	const outOfSight = () => (panel?.getBoundingClientRect().top ?? 0) < 0;
	$effect(() => {
		const sent = atBar.filter((c) => c.order?.status === 'pending');
		for (const { place, order } of sent) {
			if (seen && order && !seen.has(order.id) && outOfSight()) toasts.push(`Number ${place.number} has ordered: ${roundsText(order)}.`, 'ok');
		}
		seen = new Set([...(seen ?? []), ...sent.map((c) => c.order!.id)]);
	});

	/** The guest whose order the bartender is typing in. */
	let taking = $state<{ place: Place; order?: Order } | null>(null);

	async function paid(p: Place, order: Order, payment?: Payment) {
		if (busy) return;
		busy = true;
		if (!(await bar.accept(order, payment)) && bar.error) toasts.push(bar.error, 'out', 8000);
		busy = false;
	}

	/** Someone who walks up without a phone. With nobody waiting, take their order straight away. */
	async function noPhone() {
		if (busy) return;
		busy = true;
		const place = await bar.addPlace('', true);
		busy = false;
		if (!place) return;
		if (place.status === 'called') taking = { place };
		else toasts.push(`Tell them they are number ${place.number}.`, 'ok', 8000);
	}

	const STATE: Record<PlaceStatus, string> = {
		waiting: 'waiting',
		called: 'at the bar',
		served: 'served',
		skipped: 'not here',
		left: 'left'
	};

	/** Moving a place to another phone: the code that phone scans. */
	let moving = $state<{ place: Place; svg: string } | null>(null);
	let moveDialog = $state<HTMLDialogElement>();

	async function toNewPhone(p: Place) {
		if (busy) return;
		busy = true;
		try {
			const qr = qrcode(0, 'M');
			qr.addData(`${location.origin}${location.pathname}${placeLink(p.id, await bar.movePlace(p))}`);
			qr.make();
			moving = { place: p, svg: qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) };
			moveDialog?.showModal();
		} catch (err) {
			toasts.push(err instanceof Error ? err.message : 'That did not work.', 'out');
		} finally {
			busy = false;
		}
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (busy) return;
		busy = true;
		const place = await bar.addPlace(name);
		busy = false;
		if (!place) return;
		name = '';
		toasts.push(`Tell them they are number ${place.number}.`, 'ok', 8000);
	}
</script>

{#if show}
	<section bind:this={panel} class="queue card" aria-label="Guest queue">
		<div class="spread">
			<h2>Queue</h2>
			<span class="muted">{waiting.length} waiting</span>
		</div>

		{#each atBar as { place: p, order } (p.id)}
			<div class="called" class:pay={order} transition:slide={{ duration: calm(200) }}>
				<b class="num">{p.number}</b>
				<div class="what">
					<span class="eyebrow" class:late={!order && late(p)}>{p.name ? `${p.name} · ` : ''}{since(p)}</span>
					{#if order}
						<p class="drinks">{roundsText(order)}</p>
						{#if order.status === 'ready'}<p class="muted">Made. Waiting for them to collect.</p>{/if}
					{:else if event?.queueOnly}
						<p>{p.noPhone ? 'No phone. Take their order here.' : 'Choosing on their phone.'}</p>
					{:else}
						<p>At the bar now.</p>
					{/if}
				</div>
				{#if order && order.payment !== 'open' && order.status === 'pending'}<b class="total">{money(order.total, bar.core.currency)}</b>{/if}
				<div class="acts">
					{#if order?.status === 'pending'}
						{#if order.payment === 'open'}
							<button class="btn primary big" disabled={busy} aria-label={`Make the order for number ${p.number}`} onclick={() => paid(p, order)}>Here, make it</button>
						{:else}
							<button class="btn primary big" disabled={busy} aria-label={`Number ${p.number} paid cash`} onclick={() => paid(p, order, 'cash')}>Paid cash</button>
							<button class="btn primary big" disabled={busy} aria-label={`Number ${p.number} paid by card`} onclick={() => paid(p, order, 'digital')}>Paid card</button>
						{/if}
						<button class="btn small quiet" disabled={busy} aria-label={`Change the order for number ${p.number}`} onclick={() => (taking = { place: p, order })}>Change</button>
						<button class="btn small quiet" disabled={busy} aria-label={`Number ${p.number} is not here`} onclick={() => move(p, 'skipped')}>Not here</button>
					{:else if order}
						<button class="btn primary big wide" disabled={busy} aria-label={`Number ${p.number} has their drinks`} onclick={() => bar.setStatus(order, 'served')}>Handed over</button>
					{:else}
						{#if event?.queueOnly}
							<button class="btn big" class:primary={p.noPhone} disabled={busy} aria-label={`Take the order for number ${p.number}`} onclick={() => (taking = { place: p })}>Take order</button>
							<button class="btn quiet big" disabled={busy} aria-label={`Number ${p.number} is not here`} onclick={() => move(p, 'skipped')}>Not here</button>
						{:else}
							<button class="btn primary big" disabled={busy} aria-label={`Number ${p.number} served`} onclick={() => move(p, 'served')}>Served</button>
							<button class="btn quiet big" disabled={busy} aria-label={`Number ${p.number} is not here`} onclick={() => move(p, 'skipped')}>Not here</button>
						{/if}
					{/if}
				</div>
			</div>
		{/each}

		{#if making.length}
			<p class="muted">Paid, to make: {#each making as { place: p }, i (p.id)}{i ? ', ' : ''}<b class="paid">{p.number}</b>{/each}</p>
		{/if}

		{#if waiting.length}
			<button class="btn primary next" disabled={busy} onclick={() => move(waiting[0], 'called')}>
				Call number {label(waiting[0])}
			</button>
			{#if waiting.length > 1}
				<ol class="line" aria-label="Waiting">
					{#each waiting.slice(1, 13) as p (p.id)}
						<li animate:flip={{ duration: calm(250) }}>
							<button disabled={busy} title="Call out of turn" aria-label={`Call number ${label(p)} out of turn`} onclick={() => move(p, 'called')}>
								<b>{p.number}</b>{#if p.name}<span>{p.name}</span>{/if}<small>{minutes(p.at)}</small>
							</button>
						</li>
					{/each}
					{#if waiting.length > 13}<li class="muted more">and {waiting.length - 13} more</li>{/if}
				</ol>
			{/if}
		{:else}
			<p class="muted">Nobody is waiting. Guests appear here when they take a number.</p>
		{/if}

		{#if event?.queueOnly}
			<button class="btn quiet" disabled={busy} onclick={noPhone}>Guest without a phone</button>
		{/if}

		<details>
			<summary>Phone died, no phone, or called by mistake?</summary>
			<label class="find">
				Find a guest
				<input bind:value={find} type="search" autocomplete="off" placeholder="Number or name" />
			</label>
			{#if found.length}
				<ul class="found">
					{#each found as p (p.id)}
						<li class="spread">
							<span>{label(p)} <span class="muted">· {STATE[p.status]}</span></span>
							<span class="row">
								{#if p.status === 'waiting' || p.status === 'called'}
									<button class="btn small quiet" disabled={busy} aria-label={`Move number ${p.number} to another phone`} onclick={() => toNewPhone(p)}>New phone</button>
								{/if}
								{#if p.status !== 'called'}
									<button class="btn small quiet" disabled={busy} aria-label={`${p.status === 'waiting' ? 'Call' : 'Bring back'} number ${p.number}`} onclick={() => move(p, 'called')}>
										{p.status === 'waiting' ? 'Call now' : 'Bring back'}
									</button>
								{/if}
							</span>
						</li>
					{/each}
				</ul>
			{:else if wanted}
				<p class="muted">Nobody in this queue by that number or name.</p>
			{/if}
			<form class="row" onsubmit={add}>
				<input bind:value={name} maxlength={NAME_MAX} aria-label="Guest's name (optional)" placeholder="Name (optional)" />
				<button class="btn small" disabled={busy}>Give a number</button>
			</form>
		</details>
	</section>
{/if}

{#if taking}
	<PlaceOrder place={taking.place} order={taking.order} onclose={() => (taking = null)} />
{/if}

<dialog bind:this={moveDialog} class="move" aria-label="Move to another phone" onclose={() => (moving = null)}>
	{#if moving}
		<h2>Number {label(moving.place)}</h2>
		<p>Scan this with the other phone. It takes over the place, with the same number.</p>
		<div class="qr">{@html moving.svg}</div>
		<button class="btn" onclick={() => moveDialog?.close()}>Done</button>
	{/if}
</dialog>

<style>
	.move {
		width: min(92vw, 380px);
		padding: 24px;
		border: 1px solid var(--gilt);
		background: var(--olive-raised);
		color: var(--vellum);
		text-align: center;
	}
	.move::backdrop {
		background: rgb(0 0 0 / 0.6);
	}
	.move .qr {
		margin: 16px 0;
		padding: 8px;
		background: #fff;
	}
	.find {
		display: block;
		margin-top: 12px;
	}
	.queue {
		display: grid;
		gap: 14px;
		margin-bottom: 20px;
	}
	.called {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
		padding: 12px 16px;
		border: 1px solid var(--available);
	}
	/* Waiting on the bartender: money to take, or drinks to hand over. */
	.called.pay {
		border-width: 2px;
		border-color: var(--gilt);
		background: color-mix(in srgb, var(--gilt) 10%, transparent);
	}
	.what {
		flex: 1 1 160px;
	}
	.drinks {
		font-size: 20px;
		line-height: 1.3;
	}
	.late {
		color: var(--out);
	}
	.total {
		font-size: 28px;
		color: var(--gilt);
		white-space: nowrap;
	}
	.paid {
		color: var(--gilt);
	}
	.acts {
		flex: 1 1 100%;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.big {
		min-height: 60px;
		font-size: 16px;
	}
	.wide {
		grid-column: 1 / -1;
	}
	.num {
		font-family: var(--f-display);
		font-weight: 400;
		font-size: 48px;
		line-height: 1;
		color: var(--gilt);
		min-width: 1.2em;
		text-align: center;
	}
	.next {
		min-height: 60px;
		font-size: 18px;
		width: 100%;
	}
	.line {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.line button {
		font: inherit;
		color: var(--vellum);
		background: none;
		border: 1px solid var(--line);
		min-height: 44px;
		padding: 6px 12px;
		display: inline-flex;
		align-items: baseline;
		gap: 8px;
		cursor: pointer;
	}
	.line button:hover {
		border-color: var(--gilt);
	}
	.line b {
		color: var(--gilt);
	}
	.line small {
		color: var(--muted);
	}
	.more {
		align-self: center;
	}
	summary {
		cursor: pointer;
		color: var(--muted);
	}
	details form {
		margin-top: 12px;
	}
	details input {
		flex: 1 1 160px;
	}
	.found {
		list-style: none;
		margin: 12px 0 0;
		padding: 0;
	}
	.found li {
		padding: 6px 0;
		border-top: 1px solid var(--line);
	}
</style>

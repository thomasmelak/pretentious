<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { flip } from 'svelte/animate';
	import { fade, fly, scale } from 'svelte/transition';
	import { bar } from '#lib/bar.svelte.ts';
	import DrinkIllustration from '#lib/components/DrinkIllustration.svelte';
	import GlassIcon from '#lib/components/GlassIcon.svelte';
	import GuestQueue from '#lib/components/GuestQueue.svelte';
	import GuestRequests from '#lib/components/GuestRequests.svelte';
	import { whoFor } from '#lib/shared/guest.ts';
	import { placesIn } from '#lib/shared/places.ts';
	import { calm } from '#lib/motion.ts';
	import {
		countName,
		DEFAULT_COLOR,
		listNames,
		menuRows,
		orderName,
		orderNumbers,
		profileOf,
		queue,
		queuedCounts,
		rounds,
		roundsText,
		runningLow,
		type Supply,
		type Round,
		findRecipe
	} from '#lib/shared/logic.ts';
	import { countable, formatMl, formatOz, measures, scaled } from '#lib/shared/measure.ts';
	import type { Order, Recipe } from '#lib/shared/types.ts';
	import { pour } from '#lib/stores/pour.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	const event = $derived(bar.active);
	const waiting = $derived(event ? queue(bar.orders, event.id) : []);
	const readyCount = $derived(event ? queue(bar.orders, event.id, 'ready').length : 0);
	const numbers = $derived(orderNumbers(bar.orders));
	const order = $derived<Order | undefined>(waiting[0]);
	const upNext = $derived(waiting.slice(1));
	const drinksWaiting = $derived(waiting.reduce((n, o) => n + o.lines.reduce((m, l) => m + l.qty, 0), 0));

	const list = $derived(order ? rounds(order) : []);
	const done = $derived(order && $pour.orderId === order.id ? $pour.done : []);
	const current = $derived<Round | undefined>(list.find((r) => !done.includes(r.recipeId)));
	const allMade = $derived(list.length > 0 && !current);
	const recipe = $derived<Recipe | undefined>(current ? findRecipe(bar.core, current.recipeId) : undefined);
	/** More of the same drink further down the queue: worth making in one go. */
	const later = $derived(current ? (queuedCounts(upNext).get(current.recipeId) ?? 0) : 0);

	// Ingredients that will run out within a few drinks. Dismissing one hides it until it drops further.
	const low = $derived(event ? runningLow(bar.core, event) : []);
	let snoozed = $state<Record<string, number>>({});
	const warnings = $derived(low.filter((s) => !(s.id in snoozed) || (s.drinksLeft ?? 0) < snoozed[s.id]));

	let busy = $state(false);
	let lastReady = $state<Order | null>(null);
	let now = $state(Date.now());

	onMount(() => {
		// Messages come in over the header here, clear of the recipe and the button about to be tapped.
		document.body.classList.add('toasts-top');
		const stopWatching = bar.watch(4000);
		const tick = setInterval(() => (now = Date.now()), 15_000);
		return () => {
			document.body.classList.remove('toasts-top');
			stopWatching();
			clearInterval(tick);
		};
	});

	/** "Order 14", or "Number 5" for a guest called from the queue. */
	const called = (o: Order) => orderName(o, numbers.get(o.id));
	/** The next guest to call, once this one has their drinks. */
	const nextUp = $derived(event ? placesIn(bar.places, event.id, 'waiting')[0] : undefined);

	function waited(o: Order) {
		const minutes = Math.max(0, Math.floor((now - new Date(o.at).getTime()) / 60_000));
		return minutes < 1 ? 'just now' : minutes === 1 ? '1 min' : `${minutes} min`;
	}

	const colorOf = (r?: Recipe) => r?.color || DEFAULT_COLOR;
	const fizzy = (r?: Recipe) => (r ? profileOf(r) === 'long' : false);

	/** The drink being made, or the order to hand over. */
	let centre = $state<HTMLElement>();

	/** Bring what to do next into view, if any of it is hidden: a phone cannot show the whole page. */
	async function follow() {
		await tick();
		// Cards in the queue above are still opening or closing.
		await new Promise((done) => setTimeout(done, calm(260)));
		// All caught up: back to the queue, where the next order lands.
		if (!centre) return scrollTo({ top: 0, behavior: calm(1) ? 'smooth' : 'auto' });
		const header = document.querySelector('header.top')?.getBoundingClientRect().bottom ?? 0;
		const box = centre.getBoundingClientRect();
		if (box.top >= header && box.bottom <= innerHeight) return;
		scrollTo({ top: scrollY + box.top - header - 16, behavior: calm(1) ? 'smooth' : 'auto' });
	}

	// The first order after a quiet spell, with nobody else to take money from: straight to its recipe.
	let hadOrder: boolean | undefined;
	$effect(() => {
		const has = Boolean(order);
		const unpaid = event ? queue(bar.orders, event.id, 'pending').length : 0;
		if (has && hadOrder === false && !unpaid) follow();
		hadOrder = has;
	});

	function makeRound() {
		if (!order || !current) return;
		// Read the round before moving on: `current` becomes the next drink straight after.
		const made = current;
		pour.set({ orderId: order.id, done: [...done, made.recipeId] });
		// Use up what went into them, for the ingredients the bar keeps count of.
		bar.dispatch({ type: 'pour', recipeId: made.recipeId, qty: made.qty });
		follow();
	}

	const leftText = (s: Supply) =>
		s.level.unit === 'each'
			? `${Math.max(0, s.level.left)} left`
			: `${formatMl(Math.max(0, s.level.left) / 30)} ml (${formatOz(Math.max(0, s.level.left) / 30)} oz) left`;

	async function restocked(s: Supply) {
		if (await bar.dispatch({ type: 'level.restock', id: s.id })) {
			toasts.push(`${s.name} restocked.`, 'ok');
		}
	}

	async function eightySix(s: Supply) {
		const before = new Set(event ? menuRows(bar.core, event).filter((r) => r.available).map((r) => r.recipe.name) : []);
		if (!(await bar.dispatch({ type: 'stock.set', ids: [s.id], inStock: false }))) return;
		const after = new Set(event ? menuRows(bar.core, event).filter((r) => r.available).map((r) => r.recipe.name) : []);
		const gone = [...before].filter((n) => !after.has(n));
		toasts.push(`${s.name} is 86'd.${gone.length ? ` Off the menu: ${listNames(gone)}.` : ''}`, 'out', 7000);
	}

	/**
	 * The order is made. A guest from the queue is standing there, so their drinks go straight
	 * to them, and the next guest can be called with the same tap.
	 */
	async function markReady(to: 'ready' | 'served' = order?.guest?.place ? 'served' : 'ready', callNext = false) {
		if (!order || !allMade || busy) return;
		busy = true;
		const finished = order;
		const next = nextUp;
		const ok = await bar.setStatus(finished, to);
		if (ok) {
			lastReady = finished;
			pour.set({ orderId: '', done: [] });
			const calledNext = callNext && next && (await bar.setPlace(next, 'called'));
			toasts.push(
				`${called(finished)} is ${to === 'served' ? 'served' : 'ready for pickup'}.${calledNext ? ` Number ${next.number} is called.` : ''}`,
				'ok'
			);
			follow();
		}
		busy = false;
	}

	/** Tapped Paid on the wrong guest: back it goes, to be paid for. */
	async function notPaid() {
		if (!order || done.length || busy) return;
		busy = true;
		await bar.setStatus(order, 'pending');
		busy = false;
	}

	/** Step back: unmake the last drink, or pull the order just sent back onto the bar. */
	async function undo() {
		if (order && done.length) {
			const last = done[done.length - 1];
			pour.set({ orderId: order.id, done: done.slice(0, -1) });
			const qty = list.find((r) => r.recipeId === last)?.qty ?? 0;
			if (qty) bar.dispatch({ type: 'pour', recipeId: last, qty: -qty });
			return;
		}
		if (!lastReady || busy) return;
		busy = true;
		const back = lastReady;
		const ok = await bar.setStatus(back, 'waiting');
		busy = false;
		if (!ok) return;
		lastReady = null;
		// It is the oldest order, so it comes straight back to the top, all drinks made.
		pour.set({ orderId: back.id, done: rounds(back).map((r) => r.recipeId) });
		toasts.push(`${called(back)} is back on the bar.`);
	}

	function onKey(e: KeyboardEvent) {
		const target = e.target as HTMLElement | null;
		if (target?.closest('input, textarea, select, [contenteditable="true"], dialog')) return;
		if (e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.code === 'Space' || e.key === ' ') {
			e.preventDefault();
			if (e.repeat) return;
			// A focused button would also be clicked by the space bar when it comes back up.
			if (target instanceof HTMLButtonElement) target.blur();
			if (current) makeRound();
			else markReady(undefined, Boolean(order?.guest?.place && nextUp));
		} else if (e.key === 'Backspace') {
			e.preventDefault();
			undo();
		}
	}
</script>

<svelte:window onkeydown={onKey} />

<div class="page-head">
	<div>
		<h1>Bartender</h1>
		<p class="muted">
			{#if !event}
				No event is live. <a href="#/bar/events">Choose one</a> to start the queue.
			{:else if waiting.length}
				{waiting.length} {waiting.length === 1 ? 'order' : 'orders'} waiting, {drinksWaiting}
				{drinksWaiting === 1 ? 'drink' : 'drinks'} to make.
			{:else}
				Nothing waiting. New orders appear here by themselves.
			{/if}
		</p>
	</div>
	<p class="keys muted" aria-hidden="true">
		<kbd>Space</kbd> done <span class="sep"></span> <kbd>⌫</kbd> undo
	</p>
</div>

{#if event}
	<GuestQueue />
	<GuestRequests />
	{#if warnings.length}
		<section class="low" aria-label="Running low" aria-live="polite">
			{#each warnings as s (s.id)}
				<div
					class="warn"
					class:empty={(s.drinksLeft ?? 0) === 0}
					animate:flip={{ duration: calm(250) }}
					in:fly={{ y: -12, duration: calm(300) }}
					out:fade={{ duration: calm(150) }}
				>
					<div>
						<span class="eyebrow">{(s.drinksLeft ?? 0) === 0 ? 'Out, by the count' : 'Running low'}</span>
						<p>
							<b>{s.name}</b>:
							{(s.drinksLeft ?? 0) === 0
								? 'not enough for another drink'
								: `about ${s.drinksLeft} ${s.drinksLeft === 1 ? 'drink' : 'drinks'} left`}
							<span class="muted">· {leftText(s)} · {listNames(s.drinks)}</span>
						</p>
					</div>
					<div class="warn-actions">
						<button class="btn small primary" onclick={() => restocked(s)}>Restocked</button>
						<button class="btn small out" onclick={() => eightySix(s)}>86'd</button>
						<button
							class="btn small quiet"
							aria-label={`Hide the warning for ${s.name}`}
							onclick={() => (snoozed = { ...snoozed, [s.id]: s.drinksLeft ?? 0 })}>Later</button
						>
					</div>
				</div>
			{/each}
		</section>
	{/if}

	{#if order}
		<div class="stage">
			<!-- The order: every drink in it, and how far along it is. -->
			<section class="card order" aria-label="Current order">
				<div class="spread">
					<h2>{called(order)}</h2>
					<span class="eyebrow">{waited(order)}</span>
				</div>
				{#if order.guest}<p class="eyebrow guest">{whoFor(order)}</p>{/if}
				<ol class="rounds">
					{#each list as r (r.recipeId)}
						{@const rec = findRecipe(bar.core, r.recipeId)}
						{@const state = done.includes(r.recipeId) ? 'done' : r === current ? 'now' : 'later'}
						<li class={state} animate:flip={{ duration: calm(250) }}>
							<GlassIcon glass={rec?.glass} size={26} color={colorOf(rec)} fizz={fizzy(rec)} />
							<span class="qty">{r.qty}×</span>
							<span class="name">{r.name}</span>
							<span class="state" aria-label={state === 'done' ? 'made' : state === 'now' ? 'making now' : 'to make'}>
								{state === 'done' ? '✓' : state === 'now' ? '●' : ''}
							</span>
						</li>
					{/each}
				</ol>
				<p class="muted small">
					{countName(list.reduce((n, r) => n + r.qty, 0), 'drink')} in this order, {order.payment === 'open' ? 'open bar' : order.guest?.table ? `pays by ${order.payment === 'cash' ? 'cash' : 'card'} on delivery` : `paid ${order.payment === 'cash' ? 'cash' : 'by card'}`}.
				</p>
				{#if order.guest?.place && !done.length}
					<button class="btn small quiet" disabled={busy} onclick={notPaid}>Not paid yet? Put it back</button>
				{/if}
			</section>

			<!-- The drink being made, front and centre. -->
			<section class="centre" aria-live="polite" bind:this={centre}>
				{#if current}
					{#key `${order.id}/${current.recipeId}`}
						<div class="hero" in:fly={{ x: 80, duration: calm(300) }}>
							<div class="picture">
								<span class="make" in:scale={{ start: 0.6, duration: calm(300), delay: calm(100) }}>
									<small>Make</small>{current.qty}
								</span>
								<DrinkIllustration
									glass={recipe?.glass}
									color={colorOf(recipe)}
									garnish={recipe?.garnish}
									method={recipe?.method}
									fizz={fizzy(recipe)}
									size={240}
								/>
							</div>
							<div class="names">
								<span class="eyebrow which">
									{called(order)}{order.guest?.name ? ` · ${order.guest.name}` : ''}{list.length > 1 ? ` · ${done.length + 1} of ${list.length}` : ''}
								</span>
								<h2 class="drink-name">{countName(current.qty, current.name)}</h2>
								<p class="muted">
									{recipe?.glass ?? 'Glass'}{recipe?.garnish ? ` · ${recipe.garnish}` : ''}
								</p>
							</div>
							<!-- The recipe at a glance, where the full card would be a scroll away. -->
							{#if recipe}
								<div class="quick">
									<ul>
										{#each recipe.ingredients as i (i.id)}
											{@const each = countable(i.amount, bar.shelves.get(i.id))}
											{@const [one] = measures(i.amount, each)}
											{@const total = scaled(i.amount, current.qty, each)}
											<li class:optional={i.optional}>
												<b>{total ? total[0] : current.qty > 1 ? `${one} × ${current.qty}` : one}</b>
												<span>{bar.names.get(i.id) ?? i.id}{i.optional ? ' (optional)' : ''}</span>
												{#if total}<small>{one} each</small>{/if}
											</li>
										{/each}
									</ul>
									<p>{recipe.method}</p>
								</div>
							{:else}
								<p class="quick">This recipe is no longer in the library. Make it from memory.</p>
							{/if}
						</div>
					{/key}
					<button class="btn primary done" onclick={makeRound}>
						{current.qty === 1 ? 'Made it' : `Made all ${current.qty}`}
						<kbd>Space</kbd>
					</button>
					{#if later}
						<p class="batch" transition:fade={{ duration: calm(200) }}>
							{countName(later, current.name).replace(/^\d+ /, `${later} more `)} {later === 1 ? 'is' : 'are'} waiting in later orders.
							Worth making together.
						</p>
					{/if}
				{:else if allMade}
					<div class="confirm" in:scale={{ start: 0.9, duration: calm(350) }}>
						<div class="glasses" aria-hidden="true">
							{#each list as r, i (r.recipeId)}
								{@const rec = findRecipe(bar.core, r.recipeId)}
								<span style:--i={i}>
									<GlassIcon glass={rec?.glass} size={56} color={colorOf(rec)} fizz={fizzy(rec)} />
								</span>
							{/each}
						</div>
						<span class="eyebrow">{called(order)} is made</span>
						<h2>{roundsText(order)}</h2>
						{#if order.guest?.place}
							<button class="btn primary done" disabled={busy} onclick={() => markReady('served', Boolean(nextUp))}>
								{nextUp ? `Handed over, call ${nextUp.number}` : 'Handed over'} <kbd>Space</kbd>
							</button>
							<div class="row others">
								{#if nextUp}
									<button class="btn small quiet" disabled={busy} onclick={() => markReady('served')}>Only hand over</button>
								{/if}
								<button class="btn small quiet" disabled={busy} onclick={() => markReady('ready')}>Tell their phone it is ready</button>
							</div>
						{:else}
							<p class="muted">Mark it done and the waiter is told it is ready to pick up.</p>
							<button class="btn primary done" disabled={busy} onclick={() => markReady()}>
								Mark {called(order).toLowerCase()} done <kbd>Space</kbd>
							</button>
						{/if}
					</div>
				{/if}
				<button
					class="btn small quiet undo"
					disabled={!done.length || busy}
					onclick={undo}
				>
					Undo <kbd>⌫</kbd>
				</button>
			</section>

			<!-- How to make it. -->
			<section class="card spec" aria-label="Recipe">
				{#if current && recipe}
					<h2>{recipe.name}</h2>
					<table>
						<thead>
							<tr>
								<th scope="col">Ingredient</th>
								<th scope="col">One</th>
								{#if current.qty > 1}<th scope="col">All {current.qty}</th>{/if}
							</tr>
						</thead>
						<tbody>
							{#each recipe.ingredients as i (i.id)}
								{@const each = countable(i.amount, bar.shelves.get(i.id))}
								{@const [main, other] = measures(i.amount, each)}
								{@const total = scaled(i.amount, current.qty, each)}
								<tr class:optional={i.optional}>
									<td>{bar.names.get(i.id) ?? i.id}{i.optional ? ' (optional)' : ''}</td>
									<td>
										{main}
										{#if other}<small>{other}</small>{/if}
									</td>
									{#if current.qty > 1}
										<td class="total">
											{#if total}
												{total[0]} <small>{total[1]}</small>
											{:else}
												{main} × {current.qty}
											{/if}
										</td>
									{/if}
								</tr>
							{/each}
						</tbody>
					</table>
					<div>
						<span class="eyebrow">Method</span>
						<p>{recipe.method}</p>
					</div>
					{#if recipe.garnish}
						<div>
							<span class="eyebrow">Garnish</span>
							<p>{recipe.garnish}</p>
						</div>
					{/if}
				{:else if current}
					<h2>{current.name}</h2>
					<p class="muted">This recipe is no longer in the library. Make it from memory.</p>
				{:else}
					<h2>All made</h2>
					<p class="muted">Check the drinks against the order, then hand them over.</p>
				{/if}
			</section>
		</div>
	{:else}
		<div class="idle empty">
			<DrinkIllustration glass="Coupe" color={theme.current.brand === 'rosebar' ? '#E30A0A' : '#E2B988'} garnish="" size={140} />
			<p>All caught up. Polish a glass.</p>
			{#if lastReady}
				<button class="btn small quiet" disabled={busy} onclick={undo}>
					Bring back {called(lastReady).toLowerCase()} <kbd>⌫</kbd>
				</button>
			{/if}
		</div>
	{/if}

	<section>
		<div class="section-head">
			<h2>Up next</h2>
			<span class="muted">
				{#if readyCount}{readyCount} waiting for the waiter{/if}
			</span>
		</div>
		{#if upNext.length}
			<ol class="next">
				{#each upNext as o, i (o.id)}
					<li
						class="card"
						animate:flip={{ duration: calm(300) }}
						in:fly={{ x: 40, duration: calm(350) }}
						out:fade={{ duration: calm(150) }}
					>
						<div class="spread">
							<b>{called(o)}</b>
							<span class="eyebrow">{i === 0 ? 'Next' : waited(o)}</span>
						</div>
						<ul>
							{#each rounds(o) as r (r.recipeId)}
								{@const rec = findRecipe(bar.core, r.recipeId)}
								<li>
									<GlassIcon glass={rec?.glass} size={22} color={colorOf(rec)} fizz={fizzy(rec)} />
									<span class="qty">{r.qty}×</span>
									{r.name}
								</li>
							{/each}
						</ul>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="empty">Nothing else in the queue.</p>
		{/if}
	</section>
{/if}

<style>
	.low {
		display: grid;
		gap: 8px;
		margin-bottom: 20px;
	}
	.warn {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 16px;
		padding: 12px 16px;
		border: 1px solid var(--gilt);
		border-left-width: 4px;
		background: color-mix(in srgb, var(--gilt) 8%, transparent);
	}
	.warn .eyebrow {
		color: var(--gilt);
	}
	.warn.empty {
		border-color: var(--out);
		background: rgb(217 140 108 / 0.1);
	}
	.warn.empty .eyebrow {
		color: var(--out);
	}
	.warn p {
		margin-top: 2px;
	}
	.warn-actions {
		display: flex;
		gap: 8px;
	}
	.btn.out {
		border-color: var(--out);
		color: var(--out);
	}
	.keys {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.sep {
		width: 12px;
	}
	kbd {
		font: inherit;
		font-size: 11px;
		letter-spacing: 0.08em;
		padding: 3px 6px 1px;
		border: 1px solid currentColor;
		border-radius: 4px;
		opacity: 0.8;
	}
	.stage {
		display: grid;
		grid-template-columns: minmax(220px, 1fr) minmax(0, 1.4fr) minmax(260px, 1.1fr);
		gap: 24px;
		align-items: start;
	}
	/* The columns line up, and the space sits between the stage and what follows it. */
	.stage > section {
		margin-top: 0;
	}
	.stage,
	.idle {
		margin-bottom: 36px;
	}
	.which,
	.quick {
		display: none;
	}
	.quick ul {
		list-style: none;
		margin: 0 0 10px;
		padding: 0;
	}
	.quick li {
		display: grid;
		grid-template-columns: minmax(84px, auto) minmax(0, 1fr) auto;
		align-items: baseline;
		gap: 12px;
		padding: 7px 0;
		border-top: 1px solid var(--line);
		font-size: 19px;
		line-height: 1.25;
	}
	.quick li:last-child {
		border-bottom: 1px solid var(--line);
	}
	.quick b {
		color: var(--gilt);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.quick small,
	.quick .optional {
		color: var(--muted);
	}
	@media (max-width: 640px) {
		.keys,
		.centre kbd {
			display: none;
		}
	}
	.spread {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
	}
	.rounds,
	.next,
	.next ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.rounds li {
		display: grid;
		grid-template-columns: auto auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		padding: 10px 0;
		border-bottom: 1px solid var(--line);
		transition: opacity 250ms;
	}
	.rounds li.done {
		opacity: 0.5;
	}
	.rounds li.done .name {
		text-decoration: line-through;
	}
	.rounds li.now .name {
		color: var(--gilt);
	}
	.rounds li.now .state {
		color: var(--peacock);
	}
	.rounds li.done .state {
		color: var(--available);
	}
	.qty {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--gilt);
	}
	.rounds .qty {
		font-size: 20px;
	}
	.rounds .name {
		font-size: 18px;
	}
	.small {
		font-size: 14px;
	}
	.centre {
		display: grid;
		justify-items: center;
		text-align: center;
		gap: 14px;
		min-width: 0;
	}
	.picture {
		position: relative;
	}
	.hero {
		display: grid;
		justify-items: center;
		gap: 6px;
	}
	.make {
		position: absolute;
		top: 4px;
		right: -8px;
		z-index: 1;
		display: grid;
		place-items: center;
		width: 84px;
		height: 84px;
		border-radius: 50%;
		background: var(--gilt-fill);
		color: var(--on-gilt);
		font-family: var(--f-display);
		font-size: 40px;
		line-height: 1;
		box-shadow: 0 6px 24px rgb(0 0 0 / 0.35);
	}
	.make small {
		font-family: var(--f-sans);
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		margin-bottom: -10px;
	}
	.drink-name {
		font-size: clamp(30px, 5vw, 44px);
	}
	.done {
		min-width: min(320px, 100%);
		min-height: 60px;
		font-size: 16px;
	}
	.done kbd {
		border-color: var(--ink);
	}
	.batch {
		color: var(--peacock);
		max-width: 34ch;
	}
	.undo {
		margin-top: -4px;
	}
	.confirm {
		display: grid;
		justify-items: center;
		gap: 10px;
		padding: 28px 20px;
		border: 1px solid var(--gilt);
		background: color-mix(in srgb, var(--gilt) 8%, transparent);
		width: 100%;
	}
	.others {
		justify-content: center;
	}
	.confirm h2 {
		font-size: clamp(26px, 4vw, 34px);
	}
	.glasses {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 6px;
		margin-bottom: 8px;
	}
	.glasses span {
		animation: clink 600ms calc(var(--i) * 90ms) cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
	}
	@keyframes clink {
		from {
			opacity: 0;
			transform: translateY(16px) rotate(-8deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.glasses span {
			animation: none;
		}
	}
	.spec table {
		width: 100%;
		border-collapse: collapse;
		font-size: 16px;
	}
	.spec th {
		text-align: left;
		font-size: 11px;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--muted);
		font-weight: 600;
		padding-bottom: 6px;
	}
	.spec td {
		padding: 8px 8px 8px 0;
		border-top: 1px solid var(--line);
		vertical-align: top;
	}
	.spec td small {
		display: block;
		color: var(--muted);
		font-size: 13px;
	}
	.spec .total {
		color: var(--gilt);
		font-weight: 600;
	}
	.spec .optional {
		color: var(--muted);
	}
	.spec p {
		margin-top: 4px;
	}
	.idle {
		display: grid;
		justify-items: center;
		gap: 12px;
	}
	.next {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
		gap: 12px;
	}
	.next ul li {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 4px 0;
	}
	@media (max-width: 1000px) {
		.stage {
			grid-template-columns: minmax(0, 1fr);
		}
		.centre {
			grid-row: 1;
		}
		/* The recipe is under the drink's name instead. */
		.spec {
			display: none;
		}
		.which,
		.quick {
			display: block;
		}
		.centre .hero {
			width: 100%;
			max-width: 520px;
			grid-template-columns: auto minmax(0, 1fr);
			align-items: center;
			gap: 14px 18px;
			text-align: left;
		}
		.picture :global(svg) {
			display: block;
			width: 104px;
			height: 125px;
		}
		.picture .make {
			top: -4px;
			right: -10px;
			width: 46px;
			height: 46px;
			font-size: 26px;
		}
		.make small {
			display: none;
		}
		.quick {
			grid-column: 1 / -1;
			justify-self: stretch;
		}
		.names {
			justify-self: start;
		}
		.centre .done {
			width: 100%;
			max-width: 520px;
			min-height: 68px;
			font-size: 18px;
		}
	}
</style>

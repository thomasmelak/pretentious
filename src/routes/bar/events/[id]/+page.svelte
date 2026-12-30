<script lang="ts">
	import qrcode from 'qrcode-generator';
	import { flip } from 'svelte/animate';
	import { fade, slide } from 'svelte/transition';
	import { page } from '$app/state';
	import { ask } from '#lib/ask.svelte.ts';
	import { bar } from '#lib/bar.svelte.ts';
	import Count from '#lib/components/Count.svelte';
	import DrinkSheet from '#lib/components/DrinkSheet.svelte';
	import EventMark from '#lib/components/EventMark.svelte';
	import GlassIcon from '#lib/components/GlassIcon.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import PriceEdit from '#lib/components/PriceEdit.svelte';
	import { money } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import { drinkCost, menuBudget, menuRows, missing, pourCost } from '#lib/shared/logic.ts';
	import { holdMinutes } from '#lib/shared/guest.ts';
	import type { GuestMode, Recipe } from '#lib/shared/types.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	const event = $derived(bar.core.events.find((e) => e.id === page.params.id));
	const rows = $derived(event ? menuRows(bar.core, event) : []);
	const drinks = $derived(rows.filter((r) => !r.shotOf));
	const shotRows = $derived(new Map(rows.filter((r) => r.shotOf).map((r) => [r.shotOf, r])));
	const shots = $derived(new Map(event?.items.flatMap((i) => (i.shot ? [[i.recipeId, i.shot] as const] : []))));

	const live = $derived(event?.id === bar.core.activeEventId);
	const cur = $derived(bar.core.currency);
	const plan = $derived(event?.expect ?? 100);
	const budget = $derived(event ? menuBudget(bar.core, event, plan) : null);
	const margin = $derived(budget ? budget.takings - budget.buySpend : 0);

	const mode = $derived<GuestMode>(!event?.guestOrders ? 'off' : event.queueOnly ? 'queue' : 'order');
	const MODES: { id: GuestMode; label: string; about: string; done: string }[] = [
		{
			id: 'off',
			label: 'Only look at the menu',
			about: 'No code needed. Guests see the menu and order at the bar.',
			done: 'The menu is browse-only.'
		},
		{
			id: 'queue',
			label: 'Hold a place in the queue',
			about:
				'Guests scan the code, or open the menu from a link, and get a number. Their phone says how many are ahead and when it is their turn. Once you call them they pick their drinks on the phone, and pay at the bar. No sign-up.',
			done: 'Guests can hold a place in the queue with the code.'
		},
		{
			id: 'order',
			label: 'Order from their phones',
			about:
				'Guests scan the code, pick drinks and send them. They get an order number and see on their phone when it is ready. No sign-up.',
			done: 'Guests can order from their phones with the code.'
		}
	];

	async function setMode(m: (typeof MODES)[number]) {
		if (event && (await bar.dispatch({ type: 'event.guestMode', id: event.id, mode: m.id }))) toasts.push(m.done, 'ok');
	}

	// Table codes: the QR codes guests scan to order from their own phones.
	// Empty means one code for the whole bar: guests collect their drinks there.
	let tablesText = $state('');
	let codes = $state<{ table: string; url: string; svg: string }[]>([]);
	let making = $state(false);

	/** "1-12, Patio" → Table 1 … Table 12, Patio. A blank list makes one code for bar pickup. */
	function tableLabels(text: string): string[] {
		const labels: string[] = [];
		for (const part of text.split(/[,\n]/).map((p) => p.trim()).filter(Boolean)) {
			const range = part.match(/^(\d{1,3})\s*[-–]\s*(\d{1,3})$/);
			if (range) {
				const [from, to] = [Number(range[1]), Number(range[2])].sort((a, b) => a - b);
				for (let n = from; n <= Math.min(to, from + 199); n++) labels.push(`Table ${n}`);
			} else labels.push(/^\d+$/.test(part) ? `Table ${part}` : part);
		}
		return labels.slice(0, 200);
	}

	async function makeCodes() {
		if (!event || making) return;
		making = true;
		try {
			const signed = await bar.tableCodes(event.id, mode === 'queue' ? [] : tableLabels(tablesText));
			const base = `${location.origin}${location.pathname}#/table/`;
			codes = signed.map(({ table, code }) => {
				const qr = qrcode(0, 'M');
				qr.addData(base + code);
				qr.make();
				return { table, url: base + code, svg: qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) };
			});
		} catch (err) {
			toasts.push(err instanceof Error ? err.message : 'Could not make the codes.', 'out');
		} finally {
			making = false;
		}
	}

	async function retireCodes() {
		if (!event) return;
		const sure = await ask({
			title: 'Retire every printed code?',
			text: 'The codes you have printed for this event stop working. You would need to print new ones.',
			yes: 'Retire the codes',
			no: 'Keep my codes',
			icon: 'link'
		});
		if (!sure) return;
		if (await bar.dispatch({ type: 'event.retireCodes', id: event.id })) {
			codes = [];
			toasts.push('Old codes retired. Make and print fresh ones.', 'ok');
		}
	}

	/** Pour cost bands, as the trade reads them: under a quarter is healthy, over a third is dear. */
	const band = (share: number | null) => (share === null ? '' : share <= 0.25 ? 'good' : share <= 0.33 ? 'fair' : 'dear');
	const pct = (share: number) => `${Math.round(share * 100)}%`;

	function needText(n: number, unit: 'ml' | 'each') {
		if (unit === 'each') return `${Math.ceil(n)}`;
		return n >= 1000 ? `${Math.round(n / 100) / 10} l` : `${Math.round(n)} ml`;
	}

	const candidates = $derived.by(() => {
		if (!event) return [];
		const on = new Set(event.items.map((i) => i.recipeId));
		const stock = new Set(bar.core.stock);
		return bar.recipes
			.filter((r) => !on.has(r.id))
			.map((recipe) => ({ recipe, missing: missing(recipe, stock) }))
			.sort((a, b) => a.missing.length - b.missing.length);
	});
	const makeable = $derived(candidates.filter((c) => c.missing.length === 0));

	let find = $state('');
	const shownCandidates = $derived.by(() => {
		const q = find.trim().toLowerCase();
		return q
			? candidates.filter((c) => `${c.recipe.name} ${contents(c.recipe)}`.toLowerCase().includes(q))
			: candidates;
	});

	// The drink whose popup is open.
	let openDrink = $state<string | null>(null);
	const opened = $derived(bar.recipes.find((r) => r.id === openDrink));

	/** What is in it, in a line: "Gin, Campari, Sweet vermouth". */
	const contents = (recipe: Recipe) => names(recipe.ingredients.map((i) => i.id));
	const names = (ids: string[]) => ids.map((id) => bar.names.get(id) ?? id).join(', ');

	function rename(e: SubmitEvent) {
		e.preventDefault();
		if (!event) return;
		const data = new FormData(e.currentTarget as HTMLFormElement);
		bar.dispatch({
			type: 'event.update',
			id: event.id,
			name: String(data.get('name')),
			date: String(data.get('date'))
		});
		toasts.push('Details saved.', 'ok');
	}

	let uploading = $state(false);

	async function uploadLogo(field: HTMLInputElement) {
		const file = field.files?.[0];
		// Cleared so that picking the same file again still counts as a change.
		field.value = '';
		if (!event || !file || uploading) return;
		uploading = true;
		if (await bar.setLogo(event.id, file)) toasts.push('Logo saved. Guests see it at the top of the menu.', 'ok');
		else toasts.push(bar.error, 'out');
		uploading = false;
	}

	async function saveByline(e: SubmitEvent) {
		e.preventDefault();
		if (!event) return;
		const byline = String(new FormData(e.currentTarget as HTMLFormElement).get('byline') ?? '');
		if (await bar.dispatch({ type: 'event.byline', id: event.id, byline })) toasts.push('Line saved.', 'ok');
	}

	async function removeLogo() {
		if (event && (await bar.dispatch({ type: 'event.logo', id: event.id, logo: null }))) toasts.push('Logo removed.', 'ok');
	}

	function addAll() {
		if (!event) return;
		const items = makeable.map((c) => ({ recipeId: c.recipe.id, price: c.recipe.price }));
		bar.dispatch({ type: 'menu.add', eventId: event.id, items });
		toasts.push(`${items.length} drinks added. The menu looks rather well.`, 'ok');
	}
</script>

{#if event}
	<div class="page-head">
		<div>
			<p class="eyebrow"><a href="#/bar/events">Events</a> / Menu</p>
			<h1>{event.name}</h1>
			<p class="muted">
				<b class="figure"><Count value={rows.length} /></b> on the menu ·
				<b class="figure"><Count value={rows.filter((r) => r.available).length} /></b> available now.
				Drinks missing an ingredient stay here but are hidden from guests until it is back.
			</p>
		</div>
		{#if live}
			<span class="badge pick">Live</span>
		{:else}
			<button
				class="btn"
				onclick={() => {
					bar.dispatch({ type: 'event.activate', id: event.id });
					toasts.push(`${event.name} is live. Guests now see its menu.`, 'ok');
				}}
			>
				Go live
			</button>
		{/if}
	</div>

	<form class="card details" onsubmit={rename}>
		<label>Event name <input name="name" value={event.name} required maxlength="80" /></label>
		<label>Date <input name="date" type="date" value={event.date} /></label>
		<button class="btn">Save details</button>
	</form>

	<section class="card logo" aria-label="Event logo">
		{#if event.logo || theme.current.event}
			<div class="shown"><EventMark {...event} /></div>
		{/if}
		<div class="about">
			<b>Event logo</b>
			<span class="muted">
				{event.logo || theme.current.event
					? 'Guests see it like this, at the top of the menu.'
					: 'Shown at the top of the guest menu, under the bar’s own. PNG or SVG with a clear background looks best.'}
			</span>
		</div>
		<div class="row">
			<label class="btn small" class:busy={uploading}>
				{uploading ? 'Uploading…' : event.logo || theme.current.event ? 'Replace' : 'Add a logo'}
				<input
					type="file"
					accept="image/png,image/jpeg,image/svg+xml,image/webp"
					disabled={uploading}
					onchange={(e) => uploadLogo(e.currentTarget)}
				/>
			</label>
			{#if event.logo}<button class="btn small quiet" onclick={removeLogo} disabled={uploading}>Remove</button>{/if}
		</div>
		{#if theme.current.event}<form class="byline" onsubmit={saveByline}>
			<label>
				Line under it
				<input name="byline" value={event.byline ?? ''} maxlength="60" placeholder={theme.current.event.byline} />
			</label>
			<button class="btn small">Save line</button>
		</form>{/if}
	</section>

	<label class="card open-bar" class:on={event.openBar}>
		<input
			type="checkbox"
			checked={Boolean(event.openBar)}
			onchange={(e) => {
				const open = e.currentTarget.checked;
				bar.dispatch({ type: 'event.openBar', id: event.id, open });
				toasts.push(open ? 'Open bar. Prices are hidden from guests and the till.' : 'Prices are back.', 'ok');
			}}
		/>
		<span>
			<b>Open bar</b>
			<span class="muted">
				No prices on the guest menu or the till, and orders go straight to the bar without payment.
				The prices below are kept for next time.
			</span>
		</span>
	</label>

	<section class="guest-ordering">
		<fieldset class="card modes">
			<legend>What guests can do with the code</legend>
			{#each MODES as m (m.id)}
				<label class:on={mode === m.id}>
					<input type="radio" name="guest-mode" value={m.id} checked={mode === m.id} onchange={() => setMode(m)} />
					<span><b>{m.label}</b> <span class="muted">{m.about}</span></span>
				</label>
			{/each}
		</fieldset>

		{#if event.guestOrders}
			<div transition:slide={{ duration: calm(250) }}>
				{#if mode === 'order'}
					<label class="card open-bar" class:on={!event.autoAccept}>
						<input
							type="checkbox"
							checked={!event.autoAccept}
							onchange={(e) => bar.dispatch({ type: 'event.autoAccept', id: event.id, on: !e.currentTarget.checked })}
						/>
						<span>
							<b>Accept table orders first</b>
							<span class="muted">
								Orders from table codes wait on the Bartender and Orders screens for someone to tap
								Accept or Decline. Turn this off to send them straight into the queue.
							</span>
						</span>
					</label>

					<form
						class="card hold"
						onsubmit={(e) => {
							e.preventDefault();
							const minutes = Number(new FormData(e.currentTarget).get('minutes'));
							bar.dispatch({ type: 'event.holdMinutes', id: event.id, minutes }).then(
								(ok) => ok && toasts.push(`Unpaid orders are held for ${minutes} minutes.`, 'ok')
							);
						}}
					>
						<span>
							<b>Collected at the bar: made once paid</b>
							<span class="muted">
								An order from the bar-wide code holds the guest's place, but the bartender only makes
								it when they come to the bar and pay. If nobody comes in time it expires as a no-show,
								and that phone cannot order again at this event.
							</span>
						</span>
						<label class="minutes">
							Hold unpaid orders for
							<span class="row">
								<input name="minutes" type="number" min="5" max="240" step="5" value={holdMinutes(event)} required />
								minutes
								<button class="btn small">Save</button>
							</span>
						</label>
					</form>
				{/if}

				<div class="card codes-card">
					<h2>{mode === 'queue' ? 'The queue code' : 'Ordering codes'}</h2>
					{#if mode === 'queue'}
						<p class="muted">
							One code for the whole bar: put it up at the bar and around the event. Call guests from
							the Bartender screen. The code works only for {event.name}, only while it is live. It is
							the same code whether guests queue or order, so one already printed keeps working.
						</p>
					{:else}
						<p class="muted">
							Leave this empty for one code for the whole bar: put it up at the bar and around the
							event, and guests collect their drinks at the bar by order number. With tables, type
							numbers, ranges like 1-12, or names, separated by commas, for one code each and
							drinks brought to the table. Codes work only for {event.name}, only while it is live.
						</p>
					{/if}
					<div class="row">
						{#if mode === 'order'}<input bind:value={tablesText} aria-label="Tables (optional)" placeholder="Optional: 1-12, Patio" />{/if}
						<button class="btn primary" onclick={makeCodes} disabled={making}>{mode === 'queue' ? 'Make the code' : 'Make codes'}</button>
						{#if codes.length}<button class="btn" onclick={() => print()}>Print</button>{/if}
					</div>
					{#if codes.length}
						<ul class="codes" class:single={codes.length === 1} aria-label="Ordering codes">
							{#each codes as c (c.url)}
								<li>
									<div class="qr">{@html c.svg}</div>
									{#if mode === 'queue'}
										<b>Hold your place</b>
										<span>Scan for a number. We call you when it is your turn.</span>
									{:else}
										<b>{c.table || 'Order from your phone'}</b>
										<span>{c.table ? 'Scan to order' : 'Scan, order, collect at the bar'}</span>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
					<p class="muted small">
						Codes keep working until the event ends. If a photo of one gets passed around,
						<button class="link" onclick={retireCodes}>retire all printed codes</button> and print new ones.
					</p>
				</div>
			</div>
		{/if}
	</section>

	<section>
		<div class="section-head"><h2>On the menu</h2></div>
		{#if rows.length}
			<ul class="list">
				{#each drinks as row (row.recipe.id)}
					{@const c = drinkCost(bar.core, row.recipe)}
					{@const shot = shots.get(row.recipe.id)}
					<li
						class:off={!row.available}
						animate:flip={{ duration: calm(300) }}
						in:slide={{ duration: calm(300) }}
						out:fade={{ duration: calm(150) }}
					>
						<button class="open" aria-haspopup="dialog" onclick={() => (openDrink = row.recipe.id)}>
							<GlassIcon glass={row.recipe.glass} color={row.recipe.color} size={40} />
							<span class="what">
								<b class="drink">{row.recipe.name}</b>
								<span class="in">{contents(row.recipe)}</span>
								{#if !row.available}
									<span class="badge out">Hidden · needs {names(row.missing)}</span>
								{/if}
								{#if c.cost > 0}
									{@const share = event.openBar ? null : pourCost(c.cost, row.price)}
									<span class="pour {band(share)}" title={c.unpriced.length ? `Not counting ${c.unpriced.join(', ')}` : undefined}>
										Costs {money(c.cost, cur, 2)}{c.unpriced.length ? '+' : ''}{share !== null ? ` · ${pct(share)} of the price` : ''}
									</span>
								{/if}
								{#if shot}
									<span class="with-shot">
										<Icon name="shot" size={16} /> Shot {shot.ml} ml{event.openBar ? '' : ` · ${money(shot.price, cur)}`}{!row.available && shotRows.get(row.recipe.id)?.available ? ' · still available' : ''}
									</span>
								{/if}
							</span>
						</button>
						<PriceEdit
							value={row.price}
							currency={bar.core.currency}
							name={row.recipe.name}
							group="event-menu"
							onsave={(price) =>
								bar.dispatch({ type: 'menu.price', eventId: event.id, recipeId: row.recipe.id, price })}
							onremove={() =>
								bar.dispatch({ type: 'menu.remove', eventId: event.id, recipeId: row.recipe.id })}
						/>
						<!-- Out of the tab order, so Tab runs down the prices. Shift+Delete while editing a price removes it. -->
						<button
							class="act"
							tabindex="-1"
							aria-label={`Remove ${row.recipe.name} from the menu`}
							onclick={() =>
								bar.dispatch({ type: 'menu.remove', eventId: event.id, recipeId: row.recipe.id })}
						>
							<Icon name="trash" size={19} />
						</button>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="empty">This menu is empty. Add drinks from the list below.</p>
		{/if}
	</section>

	{#if budget && rows.length}
		<section class="budget">
			<div class="section-head spread">
				<h2>Budget</h2>
				<label class="plan">
					Planning for
					<input
						type="number"
						min="1"
						step="10"
						value={plan}
						aria-label="Drinks you expect to pour"
						onchange={(e) => bar.dispatch({ type: 'event.expect', id: event.id, drinks: Number(e.currentTarget.value) })}
					/>
					drinks
				</label>
			</div>
			<p class="muted">
				Spread evenly over the {rows.length} drinks on the menu.
				{#if budget.priced < rows.length}
					<b class="partial">{budget.priced} of {rows.length} are fully priced</b>, so these sums are low until the rest are.
				{/if}
			</p>
			<div class="stats">
				<div class="stat">
					<span class="eyebrow">A drink costs</span>
					<b class="figure">{money(budget.avgCost, cur, 2)}</b>
					<span class="muted">
						on average{#if !event.openBar && budget.avgPrice > 0}, <span class="pour {band(pourCost(budget.avgCost, budget.avgPrice))}">{pct(budget.avgCost / budget.avgPrice)} of the price</span>{/if}
					</span>
				</div>
				<div class="stat">
					<span class="eyebrow">To buy</span>
					<b class="figure">{money(budget.buySpend, cur)}</b>
					<span class="muted">whole bottles · {money(budget.pourSpend, cur)} is poured</span>
				</div>
				{#if event.openBar}
					<div class="stat">
						<span class="eyebrow">Open bar</span>
						<b class="figure">{money(budget.buySpend / budget.drinks, cur, 2)}</b>
						<span class="muted">a drink, with nothing taken</span>
					</div>
				{:else}
					<div class="stat">
						<span class="eyebrow">Takings</span>
						<b class="figure">{money(Math.round(budget.takings), cur)}</b>
						<span class="muted">at menu prices</span>
					</div>
					<div class="stat">
						<span class="eyebrow">Left after stock</span>
						<b class="figure" class:neg={margin < 0}>{money(Math.round(margin), cur)}</b>
						<span class="muted">takings less bottles</span>
					</div>
				{/if}
			</div>
			{#if budget.unpriced.length}
				<p class="unpriced">
					No price yet for {budget.unpriced.length > 6
						? `${budget.unpriced.slice(0, 5).join(', ')} and ${budget.unpriced.length - 5} more`
						: names(budget.unpriced)}, so the sums leave them out.
					<a href="#/bar/inventory">Price them in Inventory</a>.
				</p>
			{/if}
			<details class="shopping">
				<summary>Shopping list · {budget.shopping.length} ingredients</summary>
				<table>
					<thead>
						<tr><th>Ingredient</th><th>Needed</th><th>Buy</th><th>Spend</th></tr>
					</thead>
					<tbody>
						{#each budget.shopping as p (p.id + p.unit)}
							<tr class:none={p.spend === null}>
								<td>{p.name}</td>
								<td>{needText(p.need, p.unit)}</td>
								<td>
									{#if p.packs !== null && p.size !== null}
										{p.packs} × {p.unit === 'each' ? (p.size === 1 ? 'each' : `${p.size}`) : needText(p.size, 'ml')}
									{:else}
										<span class="muted">no price</span>
									{/if}
								</td>
								<td>{p.spend !== null ? money(p.spend, cur) : '–'}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</details>
		</section>
	{/if}

	<section>
		<div class="section-head spread">
			<h2>Add drinks</h2>
			{#if makeable.length}
				<button class="btn small" onclick={addAll}>
					<Icon name="plus" size={16} /> Add all {makeable.length} ready
				</button>
			{/if}
		</div>
		<div class="search">
			<Icon name="search" />
			<input type="search" bind:value={find} aria-label="Search drinks to add" placeholder="Search by drink or ingredient" />
		</div>
		<ul class="list">
			{#each shownCandidates as c (c.recipe.id)}
				<li
					class:off={c.missing.length > 0}
					animate:flip={{ duration: calm(300) }}
					in:slide={{ duration: calm(300) }}
					out:fade={{ duration: calm(150) }}
				>
					<button class="open" aria-haspopup="dialog" onclick={() => (openDrink = c.recipe.id)}>
						<GlassIcon glass={c.recipe.glass} color={c.recipe.color} size={40} />
						<span class="what">
							<b class="drink">{c.recipe.name}</b>
							<span class="in">{contents(c.recipe)}</span>
							{#if c.missing.length === 0}
								<span class="badge ok">Ready to pour</span>
							{:else}
								<span class="badge out">Needs {names(c.missing)}</span>
							{/if}
						</span>
					</button>
					<span class="price">{money(c.recipe.price, bar.core.currency)}</span>
					<button
						class="act add"
						aria-label={`Add ${c.recipe.name} to the menu`}
						onclick={() =>
							bar.dispatch({
								type: 'menu.add',
								eventId: event.id,
								items: [{ recipeId: c.recipe.id, price: c.recipe.price }]
							})}
					>
						<Icon name="plus" />
					</button>
				</li>
			{:else}
				<li class="none">{find.trim() ? 'No drink matches. Try another name or ingredient.' : 'Every drink is on the menu.'}</li>
			{/each}
		</ul>
	</section>

	{#if opened}
		<DrinkSheet {event} recipe={opened} onclose={() => (openDrink = null)} />
	{/if}
{:else}
	<p class="empty" style="margin-top:32px">
		That event no longer exists. <a href="#/bar/events">Back to events</a>
	</p>
{/if}

<style>
	.logo {
		flex-direction: row;
		flex-wrap: wrap;
		align-items: center;
		gap: 14px 20px;
		margin-top: 12px;
	}
	.logo .about {
		flex: 1 1 220px;
		display: grid;
		gap: 4px;
	}
	.logo .about b {
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--gilt);
	}
	.logo .shown {
		flex: 0 1 230px;
	}
	.byline {
		flex: 1 1 100%;
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 10px;
	}
	.byline label {
		flex: 1 1 250px;
	}
	.byline .btn {
		min-height: 44px;
	}
	.logo label.btn {
		position: relative;
		cursor: pointer;
	}
	/* The button is the label; the file field covers it unseen, so the keyboard still reaches it. */
	.logo .btn input {
		position: absolute;
		inset: 0;
		width: 100%;
		min-height: 0;
		opacity: 0;
		cursor: pointer;
	}
	.logo label.btn:focus-within {
		outline: 2px solid var(--gilt);
		outline-offset: 2px;
	}
	.logo .busy {
		opacity: 0.6;
	}
	.modes {
		margin: 0;
		display: grid;
		gap: 14px;
	}
	.modes legend {
		float: left;
		padding: 0;
		font-family: var(--f-display);
		font-size: 24px;
		color: var(--heading);
	}
	.modes label {
		clear: both;
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 12px;
		align-items: start;
		cursor: pointer;
		font-size: inherit;
		font-weight: 400;
		letter-spacing: normal;
		text-transform: none;
		color: inherit;
	}
	.modes input {
		width: 20px;
		height: 20px;
		margin: 1px 0 0;
		accent-color: var(--gilt);
	}
	.modes b {
		display: block;
	}
	.modes .on b {
		color: var(--gilt);
	}
	.open-bar {
		flex-direction: row;
		align-items: flex-start;
		gap: 14px;
		margin: 12px 0 28px;
		cursor: pointer;
		text-transform: none;
		letter-spacing: normal;
		font-weight: 400;
		font-size: 16px;
		color: var(--vellum);
	}
	.open-bar input {
		width: 22px;
		min-height: 22px;
		height: 22px;
		margin-top: 2px;
		accent-color: var(--gilt);
		flex: none;
	}
	.open-bar > span {
		display: grid;
		gap: 4px;
	}
	.open-bar b {
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--gilt);
	}
	.guest-ordering {
		margin: -16px 0 28px;
	}
	.guest-ordering .open-bar {
		margin: 12px 0 0;
	}
	.hold {
		margin-top: 12px;
		display: grid;
		gap: 12px;
	}
	.hold > span {
		display: grid;
		gap: 4px;
	}
	.hold b {
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		color: var(--gilt);
	}
	.hold .row {
		align-items: center;
		gap: 10px;
		text-transform: none;
		letter-spacing: normal;
		font-weight: 400;
		font-size: 16px;
		color: var(--vellum);
	}
	.hold input {
		width: 90px;
	}
	.codes-card {
		margin-top: 12px;
		display: grid;
		gap: 12px;
	}
	.codes-card .row input {
		flex: 1 1 220px;
	}
	.codes {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 12px;
	}
	.codes.single {
		grid-template-columns: minmax(0, 340px);
	}
	.codes.single .qr {
		max-width: 300px;
	}
	.codes li {
		display: grid;
		justify-items: center;
		gap: 4px;
		padding: 12px;
		background: var(--paper);
		color: var(--on-paper);
		text-align: center;
		break-inside: avoid;
	}
	.codes .qr {
		width: 100%;
		max-width: 160px;
	}
	.codes .qr :global(svg) {
		display: block;
		width: 100%;
		height: auto;
	}
	.codes b {
		font-family: var(--f-display);
		font-size: 22px;
		font-weight: 400;
	}
	.codes span {
		font-size: 12px;
		letter-spacing: 0.18em;
		text-transform: uppercase;
	}
	.small {
		font-size: 14px;
	}
	.link {
		all: unset;
		color: var(--gilt);
		text-decoration: underline;
		cursor: pointer;
	}
	@media print {
		:global(body *) {
			visibility: hidden;
		}
		.codes,
		.codes :global(*) {
			visibility: visible;
		}
		.codes {
			position: absolute;
			inset: 0 0 auto 0;
			grid-template-columns: repeat(3, 1fr);
		}
		/* One code for the whole bar prints as a poster. */
		.codes.single {
			grid-template-columns: 1fr;
		}
		.codes.single .qr {
			max-width: 70%;
		}
		.codes.single b {
			font-size: 48px;
		}
	}
	.open-bar.on {
		border-color: var(--gilt);
		background: color-mix(in srgb, var(--gilt) 8%, transparent);
	}
	.details {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		align-items: end;
		gap: 12px;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.list li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 12px 16px;
		padding: 12px 8px;
		margin-inline: -8px;
		border-bottom: 1px solid var(--line);
		transition: background 200ms;
	}
	.list li:hover {
		background: color-mix(in srgb, var(--gilt) 5%, transparent);
	}
	.off :global(.glass) {
		opacity: 0.45;
	}
	.figure {
		color: var(--gilt);
		font-weight: 600;
	}
	.open {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		align-items: center;
		gap: 14px;
		padding: 0;
		font: inherit;
		text-align: left;
		color: inherit;
		background: none;
		border: 0;
		cursor: pointer;
	}
	.drink {
		font-family: var(--f-display);
		font-size: 24px;
		font-weight: 400;
		line-height: 1.2;
		color: var(--heading);
	}
	.in,
	.with-shot {
		font-size: 15px;
		line-height: 1.35;
		color: var(--muted);
	}
	.with-shot {
		display: flex;
		align-items: center;
		gap: 5px;
		font-size: 13px;
	}
	.act {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		padding: 0;
		color: var(--muted);
		background: none;
		border: 1px solid var(--line);
		cursor: pointer;
	}
	.act:hover {
		color: var(--gilt);
		border-color: var(--gilt);
	}
	.act.add {
		color: var(--gilt);
		border-color: var(--gilt);
	}
	.search {
		position: relative;
		margin-bottom: 8px;
		color: var(--muted);
	}
	.search > :global(svg) {
		position: absolute;
		left: 12px;
		top: 12px;
	}
	.search input {
		width: 100%;
		padding-left: 42px;
	}
	.list .none {
		display: block;
		color: var(--muted);
	}
	.section-head .btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.what {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.what .badge {
		white-space: normal;
	}
	.off .drink {
		color: var(--muted);
	}
	.page-head a {
		text-decoration: none;
	}
	.pour {
		font-size: 13px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.pour.good {
		color: var(--available);
	}
	.pour.fair {
		color: var(--gilt);
	}
	.pour.dear {
		color: var(--out);
	}
	.what .pour {
		display: block;
		margin-top: 2px;
	}
	.plan {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 15px;
		color: var(--muted);
		letter-spacing: 0;
		text-transform: none;
	}
	.plan input {
		width: 6em;
		min-height: 38px;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
		gap: 12px;
		margin-top: 14px;
	}
	.stat {
		display: grid;
		gap: 4px;
		padding: 14px 16px;
		border: 1px solid var(--line);
		background: rgb(0 0 0 / 0.12);
	}
	.stat b {
		font-size: 28px;
		font-weight: 400;
		color: var(--gilt);
		font-variant-numeric: tabular-nums;
	}
	.stat b.neg {
		color: var(--out);
	}
	.stat .muted {
		font-size: 14px;
	}
	.partial {
		color: var(--gilt);
		font-weight: 500;
	}
	.unpriced {
		margin-top: 12px;
		font-size: 14px;
		color: var(--muted);
	}
	.shopping {
		margin-top: 14px;
	}
	.shopping summary {
		cursor: pointer;
		font-size: 13px;
		letter-spacing: 0.16em;
		text-transform: uppercase;
		font-weight: 600;
		color: var(--gilt);
	}
	.shopping table {
		width: 100%;
		margin-top: 10px;
		border-collapse: collapse;
		font-variant-numeric: tabular-nums;
	}
	.shopping th {
		text-align: left;
		font-size: 12px;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--muted);
		font-weight: 600;
		padding: 6px 8px;
		border-bottom: 1px solid var(--line);
	}
	.shopping td {
		padding: 8px;
		border-bottom: 1px solid var(--line);
	}
	.shopping th:not(:first-child),
	.shopping td:not(:first-child) {
		text-align: right;
	}
	.shopping tr.none td {
		color: var(--muted);
	}
	@media (max-width: 520px) {
		/* The price sits over its button, so names and ingredients get the width. */
		.list li {
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 4px 10px;
		}
		.open {
			grid-row: 1 / 3;
		}
		.list li > :not(.open) {
			justify-self: end;
		}
	}
</style>

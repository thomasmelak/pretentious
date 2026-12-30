<!--
	One drink while building a menu: what is in it, what is missing, how it is made and what
	it costs. On the menu, its price, its shot and taking it off are here too.
-->
<script lang="ts">
	import { bar } from '#lib/bar.svelte.ts';
	import GlassIcon from '#lib/components/GlassIcon.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import IngredientIcon from '#lib/components/IngredientIcon.svelte';
	import PriceEdit from '#lib/components/PriceEdit.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import { money } from '#lib/format.ts';
	import { drinkCost, isShot, pourCost, SHOT_ML, SHOT_RANGE } from '#lib/shared/logic.ts';
	import { countable, measures } from '#lib/shared/measure.ts';
	import type { BarEvent, Recipe } from '#lib/shared/types.ts';

	interface Props {
		event: BarEvent;
		recipe: Recipe;
		onclose: () => void;
	}

	let { event, recipe, onclose }: Props = $props();

	const cur = $derived(bar.core.currency);
	const item = $derived(event.items.find((i) => i.recipeId === recipe.id));
	const price = $derived(item?.price ?? recipe.price);
	const cost = $derived(drinkCost(bar.core, recipe));
	const share = $derived(event.openBar ? null : pourCost(cost.cost, price));
	const stock = $derived(new Set(bar.core.stock));
	const lines = $derived(
		recipe.ingredients.map((line) => {
			const ingredient = bar.ingredients.find((i) => i.id === line.id);
			const each = countable(line.amount, ingredient?.category);
			// In millilitres first, as the bar here measures.
			const both = measures(line.amount, each);
			const text = both.find((m) => m?.endsWith(' ml')) ?? both[0];
			return { ...line, ingredient, name: ingredient?.name ?? line.id, text, here: stock.has(line.id) };
		})
	);

	/** A new shot copies the last one set up here; the first is a standard pour at half the price. */
	function setShot(on: boolean) {
		const last = event.items.flatMap((i) => (i.shot ? [i.shot] : [])).at(-1);
		const shot = !on ? null : last ? { ...last } : { ml: SHOT_ML, price: Math.round(price / 2) };
		bar.dispatch({ type: 'menu.shot', eventId: event.id, recipeId: recipe.id, shot });
	}

	function resize(field: HTMLInputElement) {
		const shot = item?.shot;
		if (!shot) return;
		if (!field.reportValidity() || !field.value) return void (field.value = String(shot.ml));
		const ml = Math.round(Number(field.value));
		bar.dispatch({ type: 'menu.shot', eventId: event.id, recipeId: recipe.id, shot: { ...shot, ml } });
	}

	function add() {
		bar.dispatch({ type: 'menu.add', eventId: event.id, items: [{ recipeId: recipe.id, price: recipe.price }] });
		onclose();
	}

	function remove() {
		bar.dispatch({ type: 'menu.remove', eventId: event.id, recipeId: recipe.id });
		onclose();
	}
</script>

<Sheet title={recipe.name} {onclose}>
	{#snippet icon()}<GlassIcon glass={recipe.glass} color={recipe.color} size={52} />{/snippet}
	{#snippet sub()}<span class="muted">{[recipe.glass, recipe.style].filter(Boolean).join(' · ')}</span>{/snippet}

	{#if recipe.note}<p class="note">{recipe.note}</p>{/if}

	<section>
		<h3><Icon name="list" /> Ingredients</h3>
		<ul>
			{#each lines as line, i (i)}
				<li class:gone={!line.here && !line.optional}>
					{#if line.ingredient}<IngredientIcon ingredient={line.ingredient} size={30} />{/if}
					<span class="nm">
						{line.name}
						{#if !line.here}<small>{line.optional ? 'Optional, out of stock' : 'Out of stock'}</small>{:else if line.optional}<small>Optional</small>{/if}
					</span>
					<b>{line.text}</b>
				</li>
			{/each}
		</ul>
	</section>

	{#if recipe.method}
		<section>
			<h3><Icon name="shaker" /> How it is made</h3>
			<p>{recipe.method}</p>
			{#if recipe.garnish}<p class="muted">Garnish: {recipe.garnish}</p>{/if}
		</section>
	{/if}

	<section>
		<h3><Icon name="coins" /> {event.openBar ? 'Cost' : 'Price and cost'}</h3>
		{#if !event.openBar}
			<div class="line">
				<span>Price</span>
				{#if item}
					<PriceEdit
						value={price}
						currency={cur}
						name={recipe.name}
						group="drink-sheet"
						onsave={(p) => bar.dispatch({ type: 'menu.price', eventId: event.id, recipeId: recipe.id, price: p })}
					/>
				{:else}<b>{money(price, cur)}</b>{/if}
			</div>
		{/if}
		<div class="line">
			<span>Costs to pour</span>
			<b>{cost.cost > 0 ? money(cost.cost, cur, 2) : 'Not known'}{cost.cost > 0 && share !== null ? ` · ${Math.round(share * 100)}%` : ''}</b>
		</div>
		{#if cost.unpriced.length}<p class="muted small">Not counting {cost.unpriced.join(', ')}: no price yet.</p>{/if}
	</section>

	{#if item && !isShot(recipe)}
		<section>
			<label class="switch">
				<Icon name="shot" />
				<span>Also sell as a shot</span>
				<input type="checkbox" checked={Boolean(item.shot)} onchange={(e) => setShot(e.currentTarget.checked)} />
			</label>
			{#if item.shot}
				{@const shot = item.shot}
				<div class="line">
					<label class="ml">
						<input
							type="number"
							min={SHOT_RANGE[0]}
							max={SHOT_RANGE[1]}
							value={shot.ml}
							aria-label="Size of the shot in ml"
							onchange={(e) => resize(e.currentTarget)}
						/>
						ml
					</label>
					<PriceEdit
						value={shot.price}
						currency={cur}
						name={`${recipe.name} shot`}
						group="drink-sheet"
						onsave={(p) =>
							bar.dispatch({ type: 'menu.shot', eventId: event.id, recipeId: recipe.id, shot: { ...shot, price: p } })}
					/>
				</div>
			{/if}
		</section>
	{/if}

	{#snippet actions()}
		{#if item}
			<button type="button" class="btn quiet" onclick={remove}><Icon name="trash" size={18} /> Take off the menu</button>
		{:else}
			<button type="button" class="btn primary" onclick={add}><Icon name="plus" size={18} /> Add to the menu</button>
		{/if}
	{/snippet}
</Sheet>

<style>
	p {
		margin: 0;
	}
	section {
		margin: 0;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 9px;
		margin: 0;
		font-family: inherit;
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--gilt);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li,
	.line {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 46px;
	}
	li {
		border-bottom: 1px solid var(--line);
	}
	.nm {
		flex: 1;
		display: grid;
		line-height: 1.25;
	}
	small,
	.small {
		font-size: 14px;
		color: var(--muted);
	}
	li b,
	.line b {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.gone .nm,
	.gone small {
		color: var(--out);
	}
	.line {
		justify-content: space-between;
	}
	.switch {
		display: flex;
		align-items: center;
		gap: 9px;
		min-height: 44px;
		font-size: 17px;
		font-weight: 400;
		letter-spacing: normal;
		text-transform: none;
		color: var(--vellum);
		cursor: pointer;
	}
	.switch span {
		flex: 1;
	}
	.switch input {
		width: 24px;
		min-height: 24px;
		height: 24px;
		accent-color: var(--gilt-fill);
	}
	.ml {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 16px;
		font-weight: 400;
		letter-spacing: normal;
		text-transform: none;
	}
	.ml input {
		width: 84px;
	}
	.btn {
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
	}
</style>

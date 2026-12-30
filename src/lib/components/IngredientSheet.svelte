<!--
	Everything about one ingredient, in one popup with one Save: how much is left, the
	bottle it comes in and what that cost. Its name and shelf rarely change, so they fold away.
-->
<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { slide } from 'svelte/transition';
	import { ask } from '#lib/ask.svelte.ts';
	import { bar } from '#lib/bar.svelte.ts';
	import Dropdown from '#lib/components/Dropdown.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import IngredientIcon from '#lib/components/IngredientIcon.svelte';
	import Sheet from '#lib/components/Sheet.svelte';
	import { money } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { CATEGORIES, FAMILIES, INGREDIENTS } from '#lib/shared/catalog.ts';
	import { ML_PER_OZ } from '#lib/shared/measure.ts';
	import { fullCount, readNumber, stockForm, stockOps, usualSize } from '#lib/shared/stockform.ts';
	import type { Category, Family, Ingredient, Op } from '#lib/shared/types.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	interface Props {
		item: Ingredient;
		/** Drinks the count still makes, when that is known. */
		drinksLeft?: number | null;
		/** Sends a stock change and says what it did to the menu. */
		onstock: (op: Op) => void;
		onclose: () => void;
		shelfIcon: Snippet<[Category]>;
		familyIcon: Snippet<[Family | '']>;
	}

	let { item, drinksLeft = null, onstock, onclose, shelfIcon, familyIcon }: Props = $props();

	const SIZES = [
		{ size: '700', label: '700 ml' },
		{ size: '750', label: '750 ml' },
		{ size: '1000', label: '1 litre' }
	];
	const FAMILY_OPTIONS = [
		{ value: '' as const, label: 'No family', hint: 'Not a base spirit' },
		...FAMILIES.map((f) => ({ value: f.id, label: f.label }))
	];

	// The popup is about the ingredient as it was when opened; other phones may count meanwhile.
	const first = untrack(() => ({ ...item }));
	const start = untrack(() => stockForm(bar.core, first));
	const level = untrack(() => bar.core.levels?.[first.id]);
	const builtIn = INGREDIENTS.find((i) => i.id === first.id);

	let form = $state({ ...start });
	let details = $state({ ...first });
	let other = $state(start.unit === 'ml' && !SIZES.some((s) => s.size === start.size));
	let problem = $state('');
	let saving = $state(false);

	const each = $derived(form.unit === 'each');
	const full = $derived(fullCount(bar.core, first.id, form, start));
	const count = $derived(readNumber(form.count));
	const things = $derived(each ? 'pieces' : 'bottles');
	const perPour = $derived.by(() => {
		const price = readNumber(form.price);
		const size = readNumber(form.size);
		if (!price || !size) return '';
		return each
			? `${money(price / size, bar.core.currency, 2)} each`
			: `${money((price / size) * ML_PER_OZ, bar.core.currency, 2)} for 30 ml`;
	});

	function pickSize(size: string) {
		if (each) form.count = start.unit === 'ml' ? start.count : '';
		form.unit = 'ml';
		form.size = size;
		other = false;
	}

	function pickOther() {
		if (each) pickSize(start.unit === 'ml' ? start.size : usualSize(first.category, 'ml'));
		other = true;
	}

	function pickPieces() {
		if (each) return;
		form = { ...form, unit: 'each', size: start.unit === 'each' ? start.size : '1', count: start.unit === 'each' ? start.count : '' };
		other = false;
	}

	/** One more or one fewer, landing on whole bottles after a part one. */
	function bump(by: 1 | -1) {
		const n = count ?? 0;
		form.count = String(by > 0 ? Math.floor(n + 1) : Math.max(0, Math.ceil(n - 1)));
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (saving) return;
		problem = '';
		let ops: Op[];
		try {
			ops = stockOps(bar.core, first.id, form, start);
		} catch (err) {
			problem = err instanceof Error ? err.message : 'That does not read right.';
			return;
		}
		const name = details.name.trim();
		if (!name) {
			problem = 'Give the ingredient a name.';
			return;
		}
		if (name !== first.name || details.category !== first.category || details.family !== first.family) {
			ops.push({ type: 'ingredient.update', ingredient: { ...details, name } });
		}
		saving = true;
		for (const op of ops) {
			if (op.type === 'stock.set') onstock(op);
			else if (!(await bar.dispatch(op))) {
				problem = bar.error || 'That did not save. Try again.';
				saving = false;
				return;
			}
		}
		if (ops.length) toasts.push(`${name} saved.`, 'ok');
		onclose();
	}

	async function remove() {
		const sure = await ask(
			builtIn
				? {
						title: `Go back to ${builtIn.name}?`,
						text: `It is called ${first.name} now. Your own details for it are undone.`,
						yes: 'Undo my changes',
						no: 'Keep my changes',
						icon: 'undo'
					}
				: { title: `Delete ${first.name}?`, text: 'It leaves the shelf.', yes: 'Delete it', no: 'Keep it', icon: 'trash' }
		);
		if (!sure) return;
		if (await bar.dispatch({ type: 'ingredient.remove', id: first.id })) {
			toasts.push(builtIn ? `${builtIn.name} is itself again.` : `${first.name} deleted.`);
			onclose();
		} else problem = bar.error;
	}
</script>

<Sheet title={first.name} {onclose}>
	{#snippet icon()}<IngredientIcon ingredient={first} size={44} />{/snippet}
	{#snippet sub()}
		<span class="muted">
			{#if !level}Not counted yet{:else if drinksLeft !== null}Enough for about {drinksLeft} {drinksLeft === 1 ? 'drink' : 'drinks'}{:else}Counted{/if}
		</span>
	{/snippet}

	<form id="ingredient-form" onsubmit={save} novalidate>
		<div class="field">
			<label for="ing-count"><Icon name="shelf" /> {things} left</label>
			<div class="stepper">
				<button type="button" class="btn step" aria-label="One fewer" onclick={() => bump(-1)} disabled={!count}><Icon name="minus" /></button>
				<input id="ing-count" inputmode="decimal" autocomplete="off" bind:value={form.count} placeholder="–" />
				<button type="button" class="btn step" aria-label="One more" onclick={() => bump(1)}><Icon name="plus" /></button>
			</div>
			{#if full !== null && count !== null && count < full}
				<button type="button" class="btn small wide" onclick={() => (form.count = String(full))}>
					<Icon name="refill" size={16} /> Restocked, back to {full}
				</button>
			{/if}
		</div>

		<div class="field">
			<span class="name" id="ing-size"><Icon name="bottle" /> Comes in</span>
			<div class="chips" role="group" aria-labelledby="ing-size">
				{#each SIZES as s (s.size)}
					<button type="button" class="chip" aria-pressed={!each && !other && form.size === s.size} onclick={() => pickSize(s.size)}>{s.label}</button>
				{/each}
				<button type="button" class="chip" aria-pressed={!each && other} onclick={pickOther}>Other</button>
				<button type="button" class="chip" aria-pressed={each} onclick={pickPieces}>Pieces</button>
			</div>
			{#if other || each}
				<label class="unit" transition:slide={{ duration: calm(180) }}>
					<input inputmode="decimal" autocomplete="off" bind:value={form.size} aria-label={each ? 'Pieces in a pack' : 'Millilitres in a bottle'} />
					<span>{each ? 'in a pack' : 'ml a bottle'}</span>
				</label>
			{/if}
		</div>

		<div class="field">
			<label for="ing-price"><Icon name="tag" /> Price for one {each ? 'pack' : 'bottle'}</label>
			<div class="unit">
				<input id="ing-price" inputmode="decimal" autocomplete="off" bind:value={form.price} placeholder="No price" />
				<span>{bar.core.currency}</span>
			</div>
			{#if perPour}<p class="muted hint">{perPour}</p>{/if}
		</div>

		<details>
			<summary><Icon name="pencil" size={18} /> Name and shelf <span class="turn"><Icon name="next" size={16} /></span></summary>
			<div class="more">
				<label>Name <input bind:value={details.name} maxlength="60" /></label>
				<Dropdown label="Shelf" options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} bind:value={details.category} icon={shelfIcon} />
				{#if details.category === 'spirit'}
					<Dropdown
						label="Spirit family"
						options={FAMILY_OPTIONS}
						value={details.family ?? ''}
						onchange={(v) => (details.family = v || undefined)}
						icon={familyIcon}
					/>
				{/if}
				{#if !builtIn}
					<button type="button" class="btn small danger" onclick={remove}><Icon name="trash" size={16} /> Delete ingredient</button>
				{:else if first.edited}
					<button type="button" class="btn small quiet" onclick={remove}><Icon name="undo" size={16} /> Restore original</button>
				{/if}
			</div>
		</details>
	</form>

	{#snippet actions()}
		<div class="save">
			{#if problem}<p class="problem" role="alert">{problem}</p>{/if}
			<button class="btn primary" form="ingredient-form" disabled={saving}><Icon name="check" size={18} /> {saving ? 'Saving' : 'Save'}</button>
		</div>
	{/snippet}
</Sheet>

<style>
	form,
	.save {
		display: grid;
		gap: 22px;
		width: 100%;
	}
	.save {
		gap: 10px;
	}
	.field {
		display: grid;
		gap: 10px;
		min-width: 0;
	}
	.field > label,
	.name {
		display: flex;
		align-items: center;
		gap: 9px;
		font-size: 13px;
		font-weight: 600;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: var(--gilt);
	}
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
	}
	.stepper {
		display: grid;
		grid-template-columns: 56px 1fr 56px;
		gap: 8px;
	}
	.stepper input {
		min-height: 52px;
		text-align: center;
		font-size: 26px;
		font-variant-numeric: tabular-nums;
	}
	.step {
		padding: 0;
	}
	.wide {
		min-height: 44px;
	}
	.chips {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 6px;
	}
	.chip {
		min-height: 44px;
		padding: 8px 2px 6px;
		font: inherit;
		font-size: 14px;
		white-space: nowrap;
		color: var(--vellum);
		background: none;
		border: 1px solid var(--line);
		cursor: pointer;
	}
	.chip[aria-pressed='true'] {
		color: var(--on-gilt);
		background: var(--gilt-fill);
		border-color: var(--gilt-fill);
	}
	.unit {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		font-size: 16px;
		font-weight: 400;
		letter-spacing: normal;
		text-transform: none;
		color: var(--muted);
	}
	.hint {
		margin: 0;
		font-size: 14px;
	}
	details {
		border-top: 1px solid var(--line);
	}
	summary {
		display: flex;
		align-items: center;
		gap: 9px;
		min-height: 48px;
		color: var(--muted);
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	.turn {
		margin-left: auto;
		transition: rotate 180ms;
	}
	[open] .turn {
		rotate: 90deg;
	}
	.more {
		display: grid;
		gap: 14px;
		padding-top: 6px;
	}
	.danger,
	.problem {
		color: var(--out);
		border-color: var(--out);
	}
	.problem {
		margin: 0;
		font-size: 15px;
	}
</style>

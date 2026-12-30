<script lang="ts">
	import { bar } from '#lib/bar.svelte.ts';
	import Sheet from '#lib/components/Sheet.svelte';
	import { money } from '#lib/format.ts';
	import { menuRows } from '#lib/shared/logic.ts';
	import type { Order, Payment, Place } from '#lib/shared/types.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	/**
	 * Take a called guest's order for them, when they have no phone or would rather talk, or
	 * correct the one they sent. Taking the payment sends it to be made.
	 */
	let { place, order, onclose }: { place: Place; order?: Order; onclose: () => void } = $props();

	const event = $derived(bar.active);
	const rows = $derived(event ? menuRows(bar.core, event).filter((r) => r.available) : []);
	// svelte-ignore state_referenced_locally
	let qty = $state<Record<string, number>>(Object.fromEntries((order?.lines ?? []).map((l) => [l.recipeId, l.qty])));
	const lines = $derived(rows.filter((r) => qty[r.recipe.id] > 0).map((r) => ({ recipeId: r.recipe.id, qty: qty[r.recipe.id], price: r.price })));
	const due = $derived(lines.reduce((sum, l) => sum + Math.round(l.price * 100) * l.qty, 0) / 100);
	let busy = $state(false);

	const add = (id: string, by: number) => (qty[id] = Math.max(0, (qty[id] ?? 0) + by));

	async function pay(payment: Payment) {
		if (!event || busy || !lines.length) return;
		busy = true;
		const ok = await bar.placeOrder({
			eventId: event.id,
			place: place.id,
			payment,
			lines: lines.map(({ recipeId, qty }) => ({ recipeId, qty }))
		});
		busy = false;
		if (ok) toasts.push(`Number ${place.number} is ready to make.`, 'ok');
		else toasts.push(bar.error || 'That did not go through. Try again.', 'out');
		if (ok) onclose();
	}
</script>

<Sheet title={`Number ${place.number}${place.name ? ` · ${place.name}` : ''}`} {onclose}>
	<ul>
		{#each rows as r (r.recipe.id)}
			{@const n = qty[r.recipe.id] ?? 0}
			<li class:on={n > 0}>
				<button type="button" class="add" aria-label={`Add ${r.recipe.name}`} onclick={() => add(r.recipe.id, 1)}>
					<span>{r.recipe.name}</span>
					{#if !event?.openBar}<small>{money(r.price, bar.core.currency)}</small>{/if}
				</button>
				{#if n > 0}
					<b>{n}</b>
					<button type="button" class="less" aria-label={`One fewer ${r.recipe.name}`} onclick={() => add(r.recipe.id, -1)}>−</button>
				{/if}
			</li>
		{:else}
			<li class="muted">Nothing on the menu can be made right now.</li>
		{/each}
	</ul>
	{#snippet actions()}
		<div class="pay">
			{#if event?.openBar}
				<button class="btn primary wide" disabled={busy || !lines.length} onclick={() => pay('open')}>Make it</button>
			{:else}
				<p class="spread wide"><span class="eyebrow">To pay</span><b class="due">{money(due, bar.core.currency)}</b></p>
				<button class="btn primary" disabled={busy || !lines.length} onclick={() => pay('cash')}>Paid cash</button>
				<button class="btn primary" disabled={busy || !lines.length} onclick={() => pay('digital')}>Paid card</button>
			{/if}
		</div>
	{/snippet}
</Sheet>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	li {
		display: flex;
		align-items: center;
		border: 1px solid var(--line);
	}
	li.on {
		border-color: var(--gilt);
	}
	li button {
		font: inherit;
		color: inherit;
		background: none;
		border: 0;
		min-height: 56px;
		cursor: pointer;
	}
	.add {
		flex: 1;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 8px 14px;
		text-align: left;
		font-size: 18px;
	}
	small {
		color: var(--muted);
	}
	li b {
		min-width: 1.6em;
		text-align: center;
		font-size: 24px;
		color: var(--gilt);
	}
	.less {
		width: 60px;
		font-size: 26px;
		border-left: 1px solid var(--line);
	}
	.pay {
		flex: 1;
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	.pay .btn {
		min-height: 60px;
	}
	.wide {
		grid-column: 1 / -1;
		margin: 0;
	}
	.due {
		font-size: 26px;
		color: var(--gilt);
	}
</style>

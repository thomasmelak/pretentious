<script lang="ts">
	import { flip } from 'svelte/animate';
	import { fly, slide } from 'svelte/transition';
	import { bar } from '#lib/bar.svelte.ts';
	import { money } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { whoFor } from '#lib/shared/guest.ts';
	import { orderNumbers, queue, roundsText } from '#lib/shared/logic.ts';
	import type { Order } from '#lib/shared/types.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	/** Orders guests sent from their phones, waiting for staff to let them through. */
	const event = $derived(bar.active);
	const pending = $derived(event ? queue(bar.orders, event.id, 'pending') : []);
	const numbers = $derived(orderNumbers(bar.orders));
	let now = $state(Date.now());
	let busy = $state<string[]>([]);

	$effect(() => {
		const tick = setInterval(() => (now = Date.now()), 15_000);
		return () => clearInterval(tick);
	});

	const ago = (o: Order) => {
		const m = Math.max(0, Math.floor((now - new Date(o.at).getTime()) / 60_000));
		return m < 1 ? 'just now' : `${m} min ago`;
	};

	async function act(o: Order, accept: boolean) {
		busy = [...busy, o.id];
		if (accept) {
			if (await bar.accept(o)) toasts.push(`Order ${numbers.get(o.id)} is in the queue.`, 'ok');
		} else {
			await bar.decline(o);
			toasts.push(`Order ${numbers.get(o.id)} declined. The guest has been told.`);
		}
		busy = busy.filter((id) => id !== o.id);
	}
</script>

{#if pending.length}
	<section class="requests" aria-label="Guest orders to accept" aria-live="polite" transition:slide={{ duration: calm(250) }}>
		<h2 class="eyebrow">From guests' phones · {pending.length} to accept</h2>
		{#each pending as o (o.id)}
			<div class="request" animate:flip={{ duration: calm(250) }} in:fly={{ y: -12, duration: calm(300) }} out:slide={{ duration: calm(200) }}>
				<div>
					<span class="eyebrow">Order {numbers.get(o.id)} · {whoFor(o)} · {ago(o)}</span>
					<p>
						<b>{roundsText(o)}</b>
						<span class="muted">
							· {o.payment === 'open' ? 'open bar' : `${money(o.total, bar.core.currency)}, pays by ${o.payment === 'cash' ? 'cash' : 'card'}`}
						</span>
					</p>
				</div>
				<div class="row">
					<button class="btn small primary" disabled={busy.includes(o.id)} onclick={() => act(o, true)}>Accept</button>
					<button class="btn small quiet" disabled={busy.includes(o.id)} onclick={() => act(o, false)}>Decline</button>
				</div>
			</div>
		{/each}
	</section>
{/if}

<style>
	.requests {
		display: grid;
		gap: 8px;
		margin-bottom: 20px;
	}
	.requests h2 {
		color: var(--peacock);
	}
	.request {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px 16px;
		padding: 12px 16px;
		border: 1px solid var(--peacock);
		background: rgb(95 168 160 / 0.1);
	}
	.request b {
		font-weight: 600;
	}
</style>

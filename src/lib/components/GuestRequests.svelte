<script lang="ts">
	import { flip } from 'svelte/animate';
	import { fly, slide } from 'svelte/transition';
	import { bar } from '#lib/bar.svelte.ts';
	import { money } from '#lib/format.ts';
	import { calm } from '#lib/motion.ts';
	import { holdUntil, paysFirst, whoFor } from '#lib/shared/guest.ts';
	import { orderNumbers, queue, roundsText } from '#lib/shared/logic.ts';
	import type { Order, Payment } from '#lib/shared/types.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	/**
	 * Orders guests sent from their phones that are not being made yet: table orders waiting
	 * for staff to accept them, and pickup orders waiting for the guest to come and pay.
	 */
	const event = $derived(bar.active);
	const pending = $derived(event ? queue(bar.orders, event.id, 'pending') : []);
	const numbers = $derived(orderNumbers(bar.orders));
	// Guests called from the queue pay on their card there.
	const toPay = $derived(pending.filter((o) => paysFirst(o) && !o.guest?.place));
	const toAccept = $derived(pending.filter((o) => !paysFirst(o)));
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

	const left = (o: Order) => {
		const m = Math.ceil((new Date(holdUntil(o, event ?? undefined)).getTime() - now) / 60_000);
		return m <= 0 ? 'expiring' : `${m} min left to pay`;
	};

	async function act(o: Order, what: 'accept' | 'decline' | 'noshow', payment?: Payment) {
		const n = numbers.get(o.id);
		busy = [...busy, o.id];
		if (what === 'accept') {
			if (await bar.accept(o, payment)) toasts.push(`Order ${n} is in the queue.`, 'ok');
		} else if (what === 'noshow') {
			await bar.noShow(o);
			toasts.push(`Order ${n} marked as a no-show. That phone cannot order again tonight.`);
		} else {
			await bar.decline(o);
			toasts.push(`Order ${n} declined. The guest has been told.`);
		}
		busy = busy.filter((id) => id !== o.id);
	}
</script>

{#if toPay.length}
	<section class="requests" aria-label="Guest orders waiting for payment" aria-live="polite" transition:slide={{ duration: calm(250) }}>
		<h2 class="eyebrow">To pay at the bar · {toPay.length} held · made once paid</h2>
		{#each toPay as o (o.id)}
			<div class="request" animate:flip={{ duration: calm(250) }} in:fly={{ y: -12, duration: calm(300) }} out:slide={{ duration: calm(200) }}>
				<b class="num" aria-label={`Order ${numbers.get(o.id)}`}>{numbers.get(o.id)}</b>
				<div class="what">
					<span class="eyebrow">{o.guest?.name ? `${o.guest.name} · ` : ''}{ago(o)} · {left(o)}</span>
					<p>
						<b>{roundsText(o)}</b>
						{#if o.payment !== 'open'}<span class="muted"> · {money(o.total, bar.core.currency)}</span>{/if}
					</p>
				</div>
				<div class="row">
					{#if o.payment === 'open'}
						<button class="btn small primary" disabled={busy.includes(o.id)} onclick={() => act(o, 'accept')}>Here, make it</button>
					{:else}
						<button class="btn small primary" disabled={busy.includes(o.id)} onclick={() => act(o, 'accept', 'cash')}>Paid cash</button>
						<button class="btn small primary" disabled={busy.includes(o.id)} onclick={() => act(o, 'accept', 'digital')}>Paid card</button>
					{/if}
					<button class="btn small quiet" disabled={busy.includes(o.id)} onclick={() => act(o, 'noshow')}>No-show</button>
				</div>
			</div>
		{/each}
	</section>
{/if}

{#if toAccept.length}
	<section class="requests" aria-label="Guest orders to accept" aria-live="polite" transition:slide={{ duration: calm(250) }}>
		<h2 class="eyebrow">From guests' phones · {toAccept.length} to accept</h2>
		{#each toAccept as o (o.id)}
			<div class="request" animate:flip={{ duration: calm(250) }} in:fly={{ y: -12, duration: calm(300) }} out:slide={{ duration: calm(200) }}>
				<b class="num" aria-label={`Order ${numbers.get(o.id)}`}>{numbers.get(o.id)}</b>
				<div class="what">
					<span class="eyebrow">{whoFor(o)} · {ago(o)}</span>
					<p>
						<b>{roundsText(o)}</b>
						<span class="muted">
							· {o.payment === 'open' ? 'open bar' : `${money(o.total, bar.core.currency)}, pays by ${o.payment === 'cash' ? 'cash' : 'card'}`}
						</span>
					</p>
				</div>
				<div class="row">
					<button class="btn small primary" disabled={busy.includes(o.id)} onclick={() => act(o, 'accept')}>Accept</button>
					<button class="btn small quiet" disabled={busy.includes(o.id)} onclick={() => act(o, 'decline')}>Decline</button>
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
		gap: 10px 16px;
		padding: 12px 16px;
		border: 1px solid var(--peacock);
		background: rgb(95 168 160 / 0.1);
	}
	.request .what {
		flex: 1 1 220px;
	}
	.request .num {
		font-family: var(--f-display);
		font-weight: 400;
		font-size: 40px;
		line-height: 1;
		color: var(--gilt);
		min-width: 1.6em;
		text-align: center;
	}
	.request p b {
		font-weight: 600;
	}
</style>

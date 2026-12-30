<script lang="ts">
	import { flip } from 'svelte/animate';
	import { slide } from 'svelte/transition';
	import { bar } from '#lib/bar.svelte.ts';
	import { calm } from '#lib/motion.ts';
	import { NAME_MAX } from '#lib/shared/guest.ts';
	import { placesIn } from '#lib/shared/places.ts';
	import type { Place, PlaceStatus } from '#lib/shared/types.ts';
	import { toasts } from '#lib/toast.svelte.ts';

	/** Guests holding a place in the queue: call the next one, then serve or skip them. */
	const event = $derived(bar.active);
	const waiting = $derived(event ? placesIn(bar.places, event.id, 'waiting') : []);
	const called = $derived(event ? placesIn(bar.places, event.id, 'called') : []);
	/** The last few dealt with, in case of a slip or a guest who turns up late. */
	const past = $derived(
		bar.places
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
	const label = (p: Place) => (p.name ? `${p.number} · ${p.name}` : `${p.number}`);

	async function move(p: Place, status: PlaceStatus) {
		if (busy) return;
		busy = true;
		await bar.setPlace(p, status);
		busy = false;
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
	<section class="queue card" aria-label="Guest queue">
		<div class="spread">
			<h2>Queue</h2>
			<span class="muted">{waiting.length} waiting</span>
		</div>

		{#each called as p (p.id)}
			<div class="called" transition:slide={{ duration: calm(200) }}>
				<b class="num">{p.number}</b>
				<div class="what">
					<span class="eyebrow">At the bar now</span>
					<p>{p.name ?? 'No name'} <span class="muted">· called {minutes(p.calledAt ?? p.at)}{minutes(p.calledAt ?? p.at) === 'just now' ? '' : ' ago'}</span></p>
				</div>
				<div class="row">
					<button class="btn small primary" disabled={busy} aria-label={`Number ${p.number} served`} onclick={() => move(p, 'served')}>Served</button>
					<button class="btn small quiet" disabled={busy} aria-label={`Number ${p.number} is not here`} onclick={() => move(p, 'skipped')}>Not here</button>
				</div>
			</div>
		{/each}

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

		<details>
			<summary>No phone, or called by mistake?</summary>
			<form class="row" onsubmit={add}>
				<input bind:value={name} maxlength={NAME_MAX} aria-label="Guest's name (optional)" placeholder="Name (optional)" />
				<button class="btn small" disabled={busy}>Give a number</button>
			</form>
			{#if past.length}
				<ul class="past">
					{#each past as p (p.id)}
						<li class="spread">
							<span>{label(p)} <span class="muted">· {p.status === 'served' ? 'served' : 'not here'}</span></span>
							<button class="btn small quiet" disabled={busy} aria-label={`Bring back number ${p.number}`} onclick={() => move(p, 'called')}>Bring back</button>
						</li>
					{/each}
				</ul>
			{/if}
		</details>
	</section>
{/if}

<style>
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
	.what {
		flex: 1 1 160px;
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
	.past {
		list-style: none;
		margin: 12px 0 0;
		padding: 0;
	}
	.past li {
		padding: 6px 0;
		border-top: 1px solid var(--line);
	}
</style>

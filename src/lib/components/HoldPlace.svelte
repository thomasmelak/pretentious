<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { api, ApiError } from '#lib/api.ts';
	import { botCheck, guest, placeLink } from '#lib/guest.svelte.ts';
	import { NAME_MAX } from '#lib/shared/guest.ts';
	import { isHeld, placeText } from '#lib/shared/places.ts';
	import type { PlaceView } from '#lib/shared/types.ts';

	/** On the guest menu: take a number, or see the one you hold. */
	let { checkKey, open }: { checkKey?: string; /** Guests can take a number now. */ open: boolean } = $props();

	// What this phone last heard, until the bar answers.
	let place = $state<PlaceView | null>(guest.place?.view ?? null);
	/** Until we know whether this phone already holds a place, offer nothing. */
	let looking = $state(Boolean(guest.place && !guest.place.view));
	let name = $state('');
	let sending = $state(false);
	let error = $state('');
	let checkBox = $state<HTMLDivElement>();
	let checkAnswer = $state('');
	let resetCheck: (() => void) | undefined;

	const held = $derived(place && isHeld(place) && !place.over ? place : null);

	async function look() {
		if (!guest.place) return;
		try {
			const { id, key } = guest.place;
			place = (await api.placeView(id, key)).place;
			guest.rememberPlace(place, key);
		} catch (err) {
			if (err instanceof ApiError && err.status === 404) {
				place = null;
				if (guest.place) guest.forgetPlace(guest.place.id);
			}
			// With no signal, keep showing what we last heard.
		} finally {
			looking = false;
		}
	}

	$effect(() => {
		untrack(look);
		const timer = setInterval(() => document.visibilityState === 'visible' && look(), 8000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (checkKey && checkBox) resetCheck = botCheck(checkBox, checkKey, (answer) => (checkAnswer = answer));
	});

	async function hold(e: SubmitEvent) {
		e.preventDefault();
		if (sending) return;
		const website = new FormData(e.currentTarget as HTMLFormElement).get('website');
		sending = true;
		error = '';
		try {
			const res = await api.holdPlace({
				...(guest.code ? { code: guest.code } : {}),
				name,
				device: guest.device,
				...(checkAnswer ? { check: checkAnswer } : {}),
				...(website ? { website: String(website) } : {})
			});
			guest.rememberPlace(res.place, res.key);
			goto(placeLink(res.place.id, res.key));
		} catch (err) {
			error = err instanceof Error ? err.message : 'That did not go through. Try again.';
			resetCheck?.();
		} finally {
			sending = false;
		}
	}
</script>

{#if held?.choose}
	<!-- The menu around this is now for ordering, so do not lead them away from it. -->
	<div class="card held called">
		<span class="number">{held.number}</span>
		<span><span class="eyebrow">Your turn</span><br />Add your drinks below and send them, then come to the bar.</span>
	</div>
{:else if held && guest.place}
	<a class="card held" class:called={held.status === 'called'} href={placeLink(guest.place.id, guest.place.key)}>
		<span class="number">{held.number}</span>
		<span><span class="eyebrow">Your number</span><br />{placeText(held)}</span>
	</a>
{:else if open && !looking}
	<form class="card hold" onsubmit={hold}>
		<h2>Hold your place</h2>
		<p>Take a number instead of standing in line. We tell you here when it is your turn. Then you pick your drinks on this phone and pay at the bar.</p>
		<label>
			<span>Your name <i>(optional)</i></span>
			<input bind:value={name} maxlength={NAME_MAX} autocomplete="nickname" placeholder="For the bartender to call" />
		</label>
		<!-- People never see this field. Bots fill it in. -->
		<label class="hp" aria-hidden="true">Website <input name="website" tabindex="-1" autocomplete="off" /></label>
		<div bind:this={checkBox}></div>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<button class="btn primary" disabled={sending}>{sending ? 'Getting your number' : 'Hold my place in the queue'}</button>
	</form>
{/if}

<style>
	.hold {
		display: grid;
		gap: 8px;
		padding: 14px 16px;
		margin-bottom: 16px;
		border-color: var(--gilt);
		text-align: center;
	}
	label {
		text-align: left;
	}
	i {
		color: var(--muted);
	}
	.btn {
		width: 100%;
		min-height: 52px;
	}
	.hp {
		position: absolute;
		left: -9999px;
	}
	.error {
		color: var(--out);
	}
	.held {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 18px;
		align-items: center;
		padding-block: 12px;
		margin-bottom: 16px;
		border-color: var(--gilt);
		color: var(--vellum);
		text-decoration: none;
	}
	.held.called {
		background: var(--gilt-fill);
		color: var(--on-gilt);
	}
	.number {
		font-family: var(--f-display);
		font-size: 56px;
		line-height: 1;
		color: var(--gilt);
	}
	.called .number,
	.called .eyebrow {
		color: inherit;
	}
</style>

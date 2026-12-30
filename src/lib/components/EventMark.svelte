<!-- Whose event it is: its own logo or, in a partner's look, theirs, and a line saying who pours. -->
<script lang="ts">
	import { BASE } from '#lib/api.ts';
	import type { EventLogo as Logo } from '#lib/shared/types.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import EventLogo from './EventLogo.svelte';

	let { name, logo, byline }: { name: string; logo?: Logo; byline?: string } = $props();

	const house = $derived(theme.current.event);
</script>

<div class:partner={house}>
	{#if logo}
		<EventLogo src={`${BASE}/api/logo/${logo.id}`} w={logo.w} h={logo.h} ink={logo.ink} {name} />
	{:else if house}
		<EventLogo {...house.logo} name={theme.current.label} />
	{/if}
</div>
{#if house}<p>{byline ?? house.byline}</p>{/if}

<style>
	/* The partner's logo crosses the eclipsed sun. */
	.partner {
		position: relative;
		display: grid;
		place-items: center;
		height: 132px;
		margin: 14px 0 20px;
	}
	.partner::before {
		content: '';
		position: absolute;
		width: 124px;
		height: 124px;
		border-radius: 50%;
		background: #070503;
		box-shadow:
			0 0 0 1.5px #ffb962,
			0 0 16px 2px #e8973caa,
			0 0 54px 6px #e8973c66;
	}
	.partner > :global(img) {
		position: relative;
		margin-block: 0;
	}
	/* Plain text, on purpose: the bar's name is only drawn as a logo from its own files. */
	p {
		margin-bottom: 10px;
		text-align: center;
		text-wrap: balance;
	}
</style>

<!-- Whose event it is: its own logo or, in a partner's look, theirs, and a line saying who pours. -->
<script lang="ts">
	import { BASE } from '#lib/api.ts';
	import type { EventLogo as Logo } from '#lib/shared/types.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import EventLogo from './EventLogo.svelte';

	let { name, logo, byline }: { name: string; logo?: Logo; byline?: string } = $props();

	const house = $derived(theme.current.event);

	const SITE = 'https://thomasmelak.github.io/pretentious/';
	/** The line in three parts, so the bar's name in it can link to its site. */
	const line = $derived((byline ?? house?.byline ?? '').split(/((?:the )?pretentious peacock)/i));
</script>

<div class:partner={house}>
	{#if logo}
		<EventLogo src={`${BASE}/api/logo/${logo.id}`} w={logo.w} h={logo.h} ink={logo.ink} {name} />
	{:else if house}
		<EventLogo {...house.logo} name={theme.current.label} />
	{/if}
</div>
{#if house}
	<p>
		{#each line as part, i}{#if i % 2}<!-- A new tab, so nobody loses their place in the queue. --><a
					href={SITE}
					target="_blank"
					rel="noopener"
					aria-label={`${part}, opens our site in a new tab`}>{part}</a
				>{:else}{part}{/if}{/each}
	</p>
{/if}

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
	/* Tall enough for a thumb, without moving the lines around it. */
	a {
		display: inline-block;
		padding: 10px 4px;
		margin: -10px -4px;
		color: inherit;
		text-decoration-color: var(--gilt);
		text-decoration-thickness: 1px;
		text-underline-offset: 4px;
	}
</style>

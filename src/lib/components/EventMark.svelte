<!-- Whose event it is: its logo and the line under it, its own or the look's. -->
<script lang="ts">
	import { BASE } from '#lib/api.ts';
	import type { EventLogo as Logo } from '#lib/shared/types.ts';
	import { theme } from '#lib/theme.svelte.ts';
	import EventLogo from './EventLogo.svelte';

	let { name, logo, byline }: { name: string; logo?: Logo; byline?: string } = $props();

	const house = $derived(theme.current.event);
	const line = $derived(byline ?? house?.byline);
</script>

{#if logo}
	<EventLogo src={`${BASE}/api/logo/${logo.id}`} w={logo.w} h={logo.h} ink={logo.ink} {name} />
{:else if house}
	<EventLogo {...house.logo} name={theme.current.label} />
{/if}
{#if line}<p>{line}</p>{/if}

<style>
	p {
		margin-bottom: 10px;
		text-align: center;
		font-size: 15px;
		font-weight: 600;
		letter-spacing: 0.06em;
		line-height: 1.3;
		color: var(--heading);
		text-wrap: balance;
	}
</style>

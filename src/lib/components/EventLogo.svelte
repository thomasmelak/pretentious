<!-- An event's own logo, kept compact whatever its shape. -->
<script lang="ts">
	import { BASE } from '#lib/api.ts';
	import type { EventLogo } from '#lib/shared/types.ts';
	import { theme } from '#lib/theme.svelte.ts';

	let { logo, name }: { logo: EventLogo; name: string } = $props();

	// Wide and square logos get about the same area, so neither shouts.
	const AREA = 9_500;
	const width = $derived.by(() => {
		const ratio = logo.w / logo.h;
		return Math.round(Math.min(Math.sqrt(AREA * ratio), 210, 84 * ratio));
	});
	/** Ink the colour of the page would vanish, so it gets a backing. */
	const backed = $derived(logo.ink === theme.current.ground);
	let failed = $state('');
</script>

{#if failed !== logo.id}
	<img
		class={backed ? `on-${logo.ink === 'dark' ? 'light' : 'dark'}` : ''}
		src={`${BASE}/api/logo/${logo.id}`}
		alt={`${name} logo`}
		width={logo.w}
		height={logo.h}
		style:width={`${width}px`}
		onerror={() => (failed = logo.id)}
	/>
{/if}

<style>
	img {
		display: block;
		box-sizing: content-box;
		max-width: calc(100% - 28px);
		height: auto;
		margin: 12px auto 4px;
	}
	.on-light,
	.on-dark {
		padding: 10px 14px;
		border-radius: 4px;
		background: var(--paper);
	}
	.on-dark {
		background: var(--on-paper);
	}
</style>

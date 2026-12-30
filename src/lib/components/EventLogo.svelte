<!-- A logo kept compact whatever its shape. -->
<script lang="ts">
	import { theme } from '#lib/theme.svelte.ts';
	import type { EventLogo } from '#lib/shared/types.ts';

	let { src, w, h, ink, name }: { src: string; name: string } & Omit<EventLogo, 'id'> = $props();

	// Wide and square logos get about the same area, so neither shouts.
	const AREA = 9_500;
	const width = $derived.by(() => {
		const ratio = w / h;
		return Math.round(Math.min(Math.sqrt(AREA * ratio), 210, 84 * ratio));
	});
	/** Ink the colour of the page would vanish, so it gets a backing. */
	const backed = $derived(ink === theme.current.ground);
	let failed = $state('');
</script>

{#if failed !== src}
	<img
		class={backed ? `on-${ink === 'dark' ? 'light' : 'dark'}` : ''}
		{src}
		alt={`${name} logo`}
		width={w}
		height={h}
		style:width={`${width}px`}
		onerror={() => (failed = src)}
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

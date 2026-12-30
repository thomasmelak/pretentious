<!--
	A drink's taste as a hexagon: one point per taste, further out the more of it there is.
	Small, it is a glanceable shape; large, it has labels.
-->
<script lang="ts">
	import { TASTES, type TasteShape } from '#lib/shared/taste.ts';

	interface Props {
		taste: TasteShape;
		/** Width in pixels. Below 120 the labels are left off. */
		size?: number;
		/** Drink name, for screen readers. */
		name?: string;
	}

	let { taste, size = 200, name = 'this drink' }: Props = $props();

	const labelled = $derived(size >= 120);
	// Room around the hexagon for the labels.
	const R = 100;
	// Labels sit beside the left and right corners, so the sides need more room than top and bottom.
	const padX = $derived(labelled ? 96 : 6);
	const padY = $derived(labelled ? 40 : 6);
	const w = $derived(R + padX);
	const h = $derived(R + padY);

	const corner = (i: number, r: number) => {
		const a = -Math.PI / 2 + (i * 2 * Math.PI) / TASTES.length;
		return [Math.cos(a) * r, Math.sin(a) * r] as const;
	};
	const ring = (r: number) => TASTES.map((_, i) => corner(i, r).join(',')).join(' ');
	// Even a trace of a taste shows as a small point, so the shape never collapses to nothing.
	const shape = $derived(TASTES.map((t, i) => corner(i, R * (0.08 + 0.92 * taste[t.id])).join(',')).join(' '));

	const words = (v: number) => (v >= 0.7 ? 'very' : v >= 0.4 ? 'quite' : v >= 0.15 ? 'a little' : 'not');
	const summary = $derived(
		`Taste of ${name}: ` + TASTES.map((t) => `${words(taste[t.id])} ${t.label.toLowerCase()}`).join(', ') + '.'
	);
</script>

<svg
	class="flavour"
	class:small={!labelled}
	width={size}
	height={Math.round((size * h) / w)}
	viewBox={`${-w} ${-h} ${w * 2} ${h * 2}`}
	role="img"
	aria-label={summary}
>
	{#each [1, 0.66, 0.33] as r (r)}
		<polygon class="grid" points={ring(R * r)} />
	{/each}
	{#if labelled}
		{#each TASTES as _, i (i)}
			{@const [x, y] = corner(i, R)}
			<line class="grid" x1="0" y1="0" x2={x} y2={y} />
		{/each}
	{/if}
	<polygon class="shape" points={shape} />
	{#if labelled}
		{#each TASTES as t, i (t.id)}
			{@const [x, y] = corner(i, R + 16)}
			<text {x} y={y + 6} text-anchor={Math.abs(x) < 5 ? 'middle' : x > 0 ? 'start' : 'end'} class:strong={taste[t.id] >= 0.5}>
				{t.label}
			</text>
		{/each}
	{/if}
</svg>

<style>
	.flavour {
		display: block;
		overflow: visible;
		flex: none;
	}
	.grid {
		fill: none;
		stroke: var(--line);
		stroke-width: 1.5;
	}
	.small .grid {
		stroke-width: 6;
	}
	.shape {
		fill: color-mix(in srgb, var(--gilt) 28%, transparent);
		stroke: var(--gilt);
		stroke-width: 3;
		stroke-linejoin: round;
		transition: all 400ms cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.small .shape {
		stroke-width: 9;
	}
	text {
		font-family: var(--f-sans);
		font-size: 17px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		fill: var(--muted);
	}
	text.strong {
		fill: var(--gilt);
		font-weight: 600;
	}
</style>

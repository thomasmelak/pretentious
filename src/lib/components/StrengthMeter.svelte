<!-- How strong a drink is: five rising bars, filled up to its strength, and the word for it. -->
<script lang="ts">
	import { STRENGTHS, strengthOf } from '#lib/shared/taste.ts';

	interface Props {
		/** Alcohol by volume, in percent. */
		abv: number;
		/** Also say the percentage. */
		detail?: boolean;
	}

	let { abv, detail = false }: Props = $props();

	const level = $derived(strengthOf(abv));
	const word = $derived(level ? STRENGTHS[level - 1] : 'Alcohol-free');
</script>

<span class="strength" aria-label={`${word}${abv ? `, about ${abv}% alcohol` : ''}`}>
	<span class="bars" aria-hidden="true">
		{#each [1, 2, 3, 4, 5] as n (n)}
			<span class:on={n <= level} style:height={`${4 + n * 2.4}px`}></span>
		{/each}
	</span>
	<span aria-hidden="true">{word}{detail && abv ? ` · about ${abv}% alcohol` : ''}</span>
</span>

<style>
	.strength {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 14px;
		color: var(--muted);
		white-space: nowrap;
	}
	.bars {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 16px;
	}
	.bars span {
		width: 4px;
		border-radius: 1px;
		background: var(--line);
	}
	.bars span.on {
		background: var(--gilt);
	}
</style>

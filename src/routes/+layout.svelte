<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { onNavigate } from '$app/navigation';
	import { asking } from '#lib/ask.svelte.ts';
	import Ask from '#lib/components/Ask.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import { ownFieldMessages } from '#lib/fields.ts';
	import { calm } from '#lib/motion.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	onMount(ownFieldMessages);

	// Cross-fade between screens where the browser supports it.
	onNavigate((navigation) => {
		// A question belongs to the screen that asked it.
		asking.answer(false);
		if (!document.startViewTransition || !calm(1)) return;
		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});
</script>

{@render children()}
<Toasts />
{#if asking.question}
	{#key asking.question}<Ask question={asking.question} />{/key}
{/if}
